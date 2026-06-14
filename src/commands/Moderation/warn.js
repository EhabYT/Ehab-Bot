import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { WarningService } from '../../services/warningService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const THRESHOLDS = [
    { count: 3, color: 0xFFA500, icon: '⚠️', label: '3-Warning Threshold Reached', action: 'Consider issuing a **timeout** for repeated violations.' },
    { count: 5, color: 0xED4245, icon: '🔴', label: '5-Warning Threshold Reached', action: 'Consider a **kick or ban** — this user has a significant warning history.' },
];

export default {
    data: new SlashCommandBuilder()
        .setName('warn')
        .setDescription('Issue a warning to a member')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption(o =>
            o.setName('target').setDescription('Member to warn').setRequired(true)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for the warning').setRequired(true).setMaxLength(500)
        )
        .addBooleanOption(o =>
            o.setName('silent').setDescription('Skip DMing the user (default: false)').setRequired(false)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const target    = interaction.options.getUser('target');
            const member    = interaction.options.getMember('target');
            const reason    = interaction.options.getString('reason');
            const silent    = interaction.options.getBoolean('silent') ?? false;
            const moderator = interaction.user;
            const guildId   = interaction.guildId;

            if (!member) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Not in Server', description: 'That user is not in this server.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (target.id === interaction.user.id || target.id === client.user.id) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Target', description: 'You cannot warn yourself or the bot.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const result = await WarningService.addWarning({
                guildId, userId: target.id, moderatorId: moderator.id, reason, timestamp: Date.now(),
            });

            if (!result.success) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Database Error', description: 'Failed to store the warning. Please try again.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const totalWarns = result.totalCount;

            await logModerationAction({
                client,
                guild: interaction.guild,
                event: {
                    action: 'User Warned',
                    target: `${target.tag} (${target.id})`,
                    executor: `${moderator.tag} (${moderator.id})`,
                    reason,
                    metadata: { userId: target.id, moderatorId: moderator.id, totalWarns, warningNumber: totalWarns, warningId: result.id },
                },
            });

            // DM the warned user
            if (!silent) {
                await target.send({
                    embeds: [createEmbed({ title: null, description: null })
                        .setColor(0xFFA500)
                        .setAuthor({
                            name: `⚠️ You have been warned in ${interaction.guild.name}`,
                            iconURL: interaction.guild.iconURL({ size: 64 }) ?? undefined,
                        })
                        .addFields(
                            { name: '📝 Reason',          value: reason,                inline: false },
                            { name: '⚠️ Total Warnings', value: `\`${totalWarns}\``,    inline: true  },
                            { name: '🛡️ Warned by',      value: moderator.tag,          inline: true  },
                        )
                        .setFooter({ text: 'Further violations may result in a timeout or ban.' })
                        .setTimestamp()
                    ],
                }).catch(() => null);
            }

            const threshold = THRESHOLDS.find(t => t.count === totalWarns);

            const responseEmbed = createEmbed({ title: null, description: null })
                .setColor(threshold?.color ?? 0xFFA500)
                .setAuthor({ name: '⚠️ Warning Issued', iconURL: target.displayAvatarURL({ size: 64 }) })
                .setThumbnail(target.displayAvatarURL({ size: 128, dynamic: true }))
                .addFields(
                    { name: '👤 Member',          value: `${target} (\`${target.tag}\`)`,      inline: true },
                    { name: '⚠️ Total Warnings',  value: `\`${totalWarns}\``,                   inline: true },
                    { name: '💬 DM Sent',          value: silent ? 'No *(silent)*' : '✅ Yes',   inline: true },
                    { name: '📝 Reason',           value: reason,                                inline: false },
                    { name: '🛡️ Warned by',       value: `${moderator}`,                        inline: true },
                )
                .setTimestamp();

            if (threshold) {
                responseEmbed.addFields({
                    name: `${threshold.icon} ${threshold.label}`,
                    value: threshold.action,
                    inline: false,
                });
            }

            await InteractionHelper.safeEditReply(interaction, { embeds: [responseEmbed], flags: MessageFlags.Ephemeral });

        } catch (error) {
            logger.error('Warn command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not issue the warning.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
