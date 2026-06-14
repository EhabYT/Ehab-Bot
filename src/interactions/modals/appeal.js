import { MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { getFromDb, setInDb } from '../../utils/database.js';
import {
    appealChannelKey,
    appealDataKey,
    appealPendingKey,
    buildAppealEmbed,
    buildActionRow,
} from '../../commands/Moderation/appeal.js';

// ── appeal_submit — fired after the user fills in their appeal reason ───────
const appeal_submit = {
    name: 'appeal_submit',
    async execute(interaction, client, args) {
        const [guildId] = args;
        const reason    = interaction.fields.getTextInputValue('appeal_reason').trim();
        const userId    = interaction.user.id;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
            if (!guild) {
                return interaction.editReply({
                    embeds: [createEmbed({ title: '❌ Server Not Found', description: "Could not find that server. The ID may be wrong.", color: 'error' })],
                });
            }

            // Re-check pending (race guard)
            const hasPending = await getFromDb(appealPendingKey(guildId, userId), false);
            if (hasPending) {
                return interaction.editReply({
                    embeds: [createEmbed({
                        title: '⏳ Appeal Already Pending',
                        description: `You already have a pending appeal in **${guild.name}**. Please wait for staff to review it.`,
                        color: 'warning',
                    })],
                });
            }

            // Check appeal channel still configured
            const appealChannelId = await getFromDb(appealChannelKey(guildId), null);
            if (!appealChannelId) {
                return interaction.editReply({
                    embeds: [createEmbed({
                        title: '❌ Appeals Not Set Up',
                        description: `**${guild.name}** has not configured an appeal channel. Contact the staff directly.`,
                        color: 'error',
                    })],
                });
            }

            const appealChannel = guild.channels.cache.get(appealChannelId)
                ?? await guild.channels.fetch(appealChannelId).catch(() => null);
            if (!appealChannel) {
                return interaction.editReply({
                    embeds: [createEmbed({
                        title: '❌ Appeal Channel Missing',
                        description: `The configured appeal channel no longer exists. Please contact the staff of **${guild.name}** directly.`,
                        color: 'error',
                    })],
                });
            }

            // Generate appeal ID and store data
            const appealId  = Date.now().toString(36).toUpperCase();
            const appealData = {
                userId,
                guildId,
                reason,
                appealId,
                status:      'pending',
                submittedAt: new Date().toISOString(),
            };

            await Promise.all([
                setInDb(appealDataKey(guildId, userId, appealId), appealData),
                setInDb(appealPendingKey(guildId, userId), true),
            ]);

            // Post appeal card to staff channel
            const appealUser  = await client.users.fetch(userId).catch(() => interaction.user);
            const appealEmbed = buildAppealEmbed(appealUser, guild.name, reason, appealId, 'pending');
            const actionRow   = buildActionRow(guildId, userId, appealId, false);

            await appealChannel.send({ embeds: [appealEmbed], components: [actionRow] });

            logger.info('Appeal submitted', { userId, guildId, appealId });

            await interaction.editReply({
                embeds: [createEmbed({
                    title: '📋 Appeal Submitted',
                    description: `Your ban appeal has been submitted to **${guild.name}** staff for review.\n\n**Appeal ID:** \`${appealId}\`\n\nYou will receive a DM when your appeal has been reviewed. Please be patient.`,
                    color: 'success',
                })],
            });

        } catch (error) {
            logger.error('Appeal submit modal error', { error: error.message, userId, guildId });
            await interaction.editReply({
                embeds: [createEmbed({
                    title: '❌ Submission Failed',
                    description: 'Something went wrong while submitting your appeal. Please try again later.',
                    color: 'error',
                })],
            });
        }
    },
};

// ── appeal_deny_reason — fired after staff fills in the deny reason modal ───
const appeal_deny_reason = {
    name: 'appeal_deny_reason',
    async execute(interaction, client, args) {
        const [guildId, userId, appealId] = args;
        const denyReason = interaction.fields.getTextInputValue('deny_reason').trim();

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);

            // Load and update appeal record
            const appealKey = appealDataKey(guildId, userId, appealId);
            const appeal    = await getFromDb(appealKey, null);
            if (appeal) {
                appeal.status     = 'denied';
                appeal.denyReason = denyReason;
                appeal.reviewedBy = interaction.user.id;
                appeal.reviewedAt = new Date().toISOString();
                await setInDb(appealKey, appeal);
            }

            // Clear pending flag
            const { deleteFromDb } = await import('../../utils/database.js');
            await deleteFromDb(appealPendingKey(guildId, userId));

            // Fetch appeal user and update embed
            const appealUser = await client.users.fetch(userId).catch(() => null);
            if (appealUser) {
                const updatedEmbed = buildAppealEmbed(appealUser, guild?.name ?? guildId, appeal?.reason ?? '—', appealId, 'denied')
                    .addFields(
                        { name: '❌ Denial Reason', value: denyReason, inline: false },
                        { name: '🛡️ Actioned By', value: `${interaction.user} — <t:${Math.floor(Date.now() / 1000)}:F>`, inline: false },
                    );

                await interaction.message.edit({
                    embeds: [updatedEmbed],
                    components: [buildActionRow(guildId, userId, appealId, true)],
                });

                // DM the user with the denial
                await appealUser.send({
                    embeds: [createEmbed({
                        title: '❌ Ban Appeal Denied',
                        description: `Your ban appeal in **${guild?.name ?? 'the server'}** has been **denied**.\n\n**Reason:**\n${denyReason}`,
                        color: 'error',
                    })],
                }).catch(() => null);
            }

            logger.info('Appeal denied', { guildId, userId, appealId, reviewerId: interaction.user.id });

            await interaction.editReply({
                embeds: [createEmbed({
                    title: '❌ Appeal Denied',
                    description: `The appeal from **${appealUser?.tag ?? userId}** has been denied. They have been notified via DM.`,
                    color: 'error',
                })],
            });

        } catch (error) {
            logger.error('Appeal deny reason modal error', { error: error.message, guildId, userId, appealId });
            await interaction.editReply({
                embeds: [createEmbed({
                    title: '❌ Error',
                    description: 'Something went wrong while processing the denial.',
                    color: 'error',
                })],
            });
        }
    },
};

export default [appeal_submit, appeal_deny_reason];
