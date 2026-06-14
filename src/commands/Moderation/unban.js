import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { ModerationService } from '../../services/moderationService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { removeTempBan, getTempBan } from '../../services/tempbanService.js';

export default {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('Unban a user from the server')
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
        .setDMPermission(false)
        .addUserOption(o =>
            o.setName('target').setDescription('The user to unban').setRequired(true)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for the unban').setRequired(false).setMaxLength(500)
        )
        .addBooleanOption(o =>
            o.setName('notify').setDescription('DM the user that they have been unbanned (default: true)').setRequired(false)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const targetUser = interaction.options.getUser('target');
            const reason     = interaction.options.getString('reason') ?? 'No reason provided';
            const notify     = interaction.options.getBoolean('notify') ?? true;
            const guild      = interaction.guild;

            // Check if there is a tempban record to clean up
            const tempBan = await getTempBan(guild.id, targetUser.id).catch(() => null);

            const result = await ModerationService.unbanUser({
                guild,
                user: targetUser,
                moderator: interaction.member,
                reason,
            });

            // Clean up tempban record if it existed
            if (tempBan) {
                await removeTempBan(guild.id, targetUser.id).catch(() => null);
            }

            // DM the user their unban notice
            if (notify) {
                await targetUser.send({
                    embeds: [createEmbed({ title: null, description: null })
                        .setColor(0x57F287)
                        .setAuthor({
                            name: `✅ You have been unbanned from ${guild.name}`,
                            iconURL: guild.iconURL({ size: 64 }) ?? undefined,
                        })
                        .addFields(
                            { name: '📝 Reason',    value: reason,                 inline: false },
                            { name: '🛡️ Unbanned by', value: interaction.user.tag, inline: true  },
                        )
                        .setFooter({ text: 'You may now rejoin the server.' })
                        .setTimestamp()
                    ],
                }).catch(() => null);
            }

            const responseEmbed = createEmbed({ title: null, description: null })
                .setColor(0x57F287)
                .setAuthor({ name: '✅ User Unbanned', iconURL: targetUser.displayAvatarURL({ size: 64 }) })
                .setThumbnail(targetUser.displayAvatarURL({ size: 128, dynamic: true }))
                .addFields(
                    { name: '👤 User',         value: `${targetUser} (\`${targetUser.tag}\`)`, inline: true  },
                    { name: '🔖 Case ID',      value: `\`#${result.caseId}\``,                  inline: true  },
                    { name: '📝 Reason',       value: reason,                                    inline: false },
                    { name: '🛡️ Unbanned by', value: `${interaction.user}`,                     inline: true  },
                    { name: '💬 DM Sent',      value: notify ? '✅ Yes' : 'No',                 inline: true  },
                )
                .setTimestamp();

            if (tempBan) {
                responseEmbed.addFields({
                    name: '⏱️ Tempban Cleared',
                    value: 'This user had an active temporary ban which has been removed.',
                    inline: false,
                });
            }

            await InteractionHelper.safeEditReply(interaction, { embeds: [responseEmbed], flags: MessageFlags.Ephemeral });

            logger.info('Unban executed', { guildId: guild.id, targetId: targetUser.id, moderatorId: interaction.user.id, caseId: result.caseId });

        } catch (error) {
            logger.error('Unban command error:', error);
            const msg = error.userMessage ?? error.message ?? 'Could not unban the user.';
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Unban Failed', description: msg, color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
