import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { ModerationService } from '../../services/moderationService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('untimeout')
        .setDescription('Remove a timeout from a member early')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption(o =>
            o.setName('target').setDescription('Member to remove the timeout from').setRequired(true)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for removing the timeout').setRequired(false).setMaxLength(500)
        )
        .addBooleanOption(o =>
            o.setName('notify').setDescription('DM the user that their timeout was lifted (default: true)').setRequired(false)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const targetUser = interaction.options.getUser('target');
            const member     = interaction.options.getMember('target');
            const reason     = interaction.options.getString('reason') ?? 'Timeout removed by moderator';
            const notify     = interaction.options.getBoolean('notify') ?? true;
            const guild      = interaction.guild;

            if (!member) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Not in Server', description: 'That user is not in this server.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            if (!member.isCommunicationDisabled()) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Not Timed Out', description: `${targetUser} is not currently timed out.`, color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            await ModerationService.removeTimeoutUser({ guild, member, moderator: interaction.member, reason });

            // DM the user
            if (notify) {
                await targetUser.send({
                    embeds: [createEmbed({ title: null, description: null })
                        .setColor(0x57F287)
                        .setAuthor({
                            name: `✅ Your timeout in ${guild.name} has been lifted`,
                            iconURL: guild.iconURL({ size: 64 }) ?? undefined,
                        })
                        .addFields(
                            { name: '📝 Reason',    value: reason,                 inline: false },
                            { name: '🛡️ Lifted by', value: interaction.user.tag,  inline: true  },
                        )
                        .setTimestamp()
                    ],
                }).catch(() => null);
            }

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: null, description: null })
                    .setColor(0x57F287)
                    .setAuthor({ name: '✅ Timeout Removed', iconURL: targetUser.displayAvatarURL({ size: 64 }) })
                    .setThumbnail(targetUser.displayAvatarURL({ size: 128, dynamic: true }))
                    .addFields(
                        { name: '👤 Member',     value: `${targetUser} (\`${targetUser.tag}\`)`, inline: true  },
                        { name: '📝 Reason',     value: reason,                                   inline: false },
                        { name: '🛡️ Lifted by', value: `${interaction.user}`,                    inline: true  },
                        { name: '💬 DM Sent',   value: notify ? '✅ Yes' : 'No',                 inline: true  },
                    )
                    .setTimestamp()
                ],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('Untimeout executed', { guildId: guild.id, targetId: targetUser.id, moderatorId: interaction.user.id });

        } catch (error) {
            logger.error('Untimeout command error:', error);
            const msg = error.userMessage ?? error.message ?? 'Could not remove the timeout.';
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Untimeout Failed', description: msg, color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
