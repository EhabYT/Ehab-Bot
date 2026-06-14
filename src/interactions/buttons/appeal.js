import { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { getFromDb, setInDb, deleteFromDb } from '../../utils/database.js';
import {
    appealDataKey,
    appealPendingKey,
    buildAppealEmbed,
    buildActionRow,
} from '../../commands/Moderation/appeal.js';

// ── Approve button ─────────────────────────────────────────────────────────
const appeal_approve = {
    name: 'appeal_approve',
    async execute(interaction, client, args) {
        const [guildId, userId, appealId] = args;

        // Permission check
        if (!interaction.member?.permissions.has(0x4n)) { // BAN_MEMBERS
            return interaction.reply({
                embeds: [createEmbed({ title: '❌ No Permission', description: 'You need **Ban Members** permission to approve appeals.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
            if (!guild) {
                return interaction.editReply({ embeds: [createEmbed({ title: '❌ Guild Not Found', description: 'Could not find that server.', color: 'error' })] });
            }

            // Unban the user
            await guild.bans.remove(userId, `Ban appeal approved by ${interaction.user.tag}`);

            // Load appeal data and mark approved
            const appealKey = appealDataKey(guildId, userId, appealId);
            const appeal    = await getFromDb(appealKey, null);
            if (appeal) {
                appeal.status     = 'approved';
                appeal.reviewedBy = interaction.user.id;
                appeal.reviewedAt = new Date().toISOString();
                await setInDb(appealKey, appeal);
            }
            await deleteFromDb(appealPendingKey(guildId, userId));

            // Fetch user and update the appeal embed
            const appealUser = await client.users.fetch(userId).catch(() => null);
            if (appealUser) {
                const updatedEmbed = buildAppealEmbed(appealUser, guild.name, appeal?.reason ?? '—', appealId, 'approved')
                    .addFields({ name: '✅ Actioned By', value: `${interaction.user} — <t:${Math.floor(Date.now() / 1000)}:F>`, inline: false });

                await interaction.message.edit({
                    embeds: [updatedEmbed],
                    components: [buildActionRow(guildId, userId, appealId, true)],
                });

                // DM the user
                await appealUser.send({
                    embeds: [createEmbed({
                        title: '✅ Ban Appeal Approved',
                        description: `Your ban appeal in **${guild.name}** has been **approved**.\n\nYou may rejoin the server. Please ensure you follow the rules to avoid further action.`,
                        color: 'success',
                    })],
                }).catch(() => null); // DMs might be closed
            }

            logger.info('Appeal approved', { guildId, userId, appealId, reviewerId: interaction.user.id });

            await interaction.editReply({
                embeds: [createEmbed({
                    title: '✅ Appeal Approved',
                    description: `**${appealUser?.tag ?? userId}** has been unbanned. They have been notified via DM.`,
                    color: 'success',
                })],
            });

        } catch (error) {
            logger.error('Appeal approve error', { error: error.message, guildId, userId, appealId });
            await interaction.editReply({
                embeds: [createEmbed({
                    title: '❌ Error',
                    description: error.code === 10026
                        ? 'This user is not banned — they may have already been unbanned.'
                        : `Could not process the approval: ${error.message}`,
                    color: 'error',
                })],
            });
        }
    },
};

// ── Deny button — opens a modal to collect reason ──────────────────────────
const appeal_deny = {
    name: 'appeal_deny',
    async execute(interaction, client, args) {
        const [guildId, userId, appealId] = args;

        if (!interaction.member?.permissions.has(0x4n)) {
            return interaction.reply({
                embeds: [createEmbed({ title: '❌ No Permission', description: 'You need **Ban Members** permission to deny appeals.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }

        const modal = new ModalBuilder()
            .setCustomId(`appeal_deny_reason:${guildId}:${userId}:${appealId}`)
            .setTitle('Deny Ban Appeal');

        const reasonInput = new TextInputBuilder()
            .setCustomId('deny_reason')
            .setLabel('Reason for denial')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Explain why this appeal is being denied. This message will be sent to the user.')
            .setMinLength(10)
            .setMaxLength(500)
            .setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        await interaction.showModal(modal);
    },
};

export default [appeal_approve, appeal_deny];
