import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ModerationService } from '../../services/moderationService.js';
import { removeTempBan, getTempBan } from '../../services/tempbanService.js';

export default {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Ban a user from the server')
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
        .setDMPermission(false)
        .addUserOption(o =>
            o.setName('target').setDescription('The user to ban').setRequired(true)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for the ban').setRequired(false).setMaxLength(500)
        )
        .addIntegerOption(o =>
            o.setName('delete_days').setDescription('Days of message history to delete (0–7, default 0)').setMinValue(0).setMaxValue(7).setRequired(false)
        )
        .addBooleanOption(o =>
            o.setName('silent').setDescription('Skip DMing the user before banning (default: false)').setRequired(false)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const user        = interaction.options.getUser('target');
            const reason      = interaction.options.getString('reason') ?? 'No reason provided';
            const deleteDays  = interaction.options.getInteger('delete_days') ?? 0;
            const silent      = interaction.options.getBoolean('silent') ?? false;
            const guild       = interaction.guild;

            if (user.id === interaction.user.id) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Target', description: 'You cannot ban yourself.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (user.id === client.user.id) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Target', description: 'You cannot ban the bot.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // DM user before banning (they lose server access after)
            if (!silent) {
                await user.send({
                    embeds: [createEmbed({ title: null, description: null })
                        .setColor(0xED4245)
                        .setAuthor({
                            name: `🔨 You have been banned from ${guild.name}`,
                            iconURL: guild.iconURL({ size: 64 }) ?? undefined,
                        })
                        .addFields(
                            { name: '📝 Reason',   value: reason,                  inline: false },
                            { name: '🛡️ Banned by', value: interaction.user.tag,   inline: true  },
                        )
                        .setFooter({ text: 'If you believe this is a mistake, contact the server staff.' })
                        .setTimestamp()
                    ],
                }).catch(() => null);
            }

            // Check if this was a tempban and clean it up
            const existingTempBan = await getTempBan(guild.id, user.id).catch(() => null);

            const result = await ModerationService.banUser({
                guild,
                user,
                moderator: interaction.member,
                reason,
                deleteDays,
            });

            // Remove tempban record if upgrading to permanent
            if (existingTempBan) {
                await removeTempBan(guild.id, user.id).catch(() => null);
            }

            const responseEmbed = createEmbed({ title: null, description: null })
                .setColor(0xED4245)
                .setAuthor({ name: '🔨 Member Banned', iconURL: user.displayAvatarURL({ size: 64 }) })
                .setThumbnail(user.displayAvatarURL({ size: 128, dynamic: true }))
                .addFields(
                    { name: '👤 User',          value: `${user} (\`${user.tag}\`)`,         inline: true  },
                    { name: '🔖 Case ID',       value: `\`#${result.caseId}\``,              inline: true  },
                    { name: '🗑️ Msg Deleted',  value: `\`${deleteDays}d\``,                  inline: true  },
                    { name: '📝 Reason',        value: reason,                                inline: false },
                    { name: '🛡️ Banned by',    value: `${interaction.user}`,                 inline: true  },
                    { name: '💬 DM Sent',       value: silent ? 'No *(silent)*' : '✅ Yes',  inline: true  },
                )
                .setTimestamp();

            if (existingTempBan) {
                responseEmbed.addFields({ name: '⏱️ Note', value: 'Upgraded from a temporary ban to a permanent ban.', inline: false });
            }

            await InteractionHelper.safeEditReply(interaction, { embeds: [responseEmbed], flags: MessageFlags.Ephemeral });

            logger.info('Ban executed', { guildId: guild.id, targetId: user.id, moderatorId: interaction.user.id, caseId: result.caseId });

        } catch (error) {
            logger.error('Ban command error:', error);
            const msg = error.userMessage ?? error.message ?? 'Could not ban the user.';
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Ban Failed', description: msg, color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
