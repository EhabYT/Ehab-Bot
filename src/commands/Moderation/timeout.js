import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const PRESET_CHOICES = [
    { name: '5 minutes',  value: 5    },
    { name: '10 minutes', value: 10   },
    { name: '30 minutes', value: 30   },
    { name: '1 hour',     value: 60   },
    { name: '3 hours',    value: 180  },
    { name: '6 hours',    value: 360  },
    { name: '12 hours',   value: 720  },
    { name: '1 day',      value: 1440 },
    { name: '1 week',     value: 10080},
];

function formatMinutes(minutes) {
    if (minutes < 60)    return `${minutes}m`;
    if (minutes < 1440)  return `${Math.floor(minutes / 60)}h${minutes % 60 > 0 ? ` ${minutes % 60}m` : ''}`;
    if (minutes < 10080) return `${Math.floor(minutes / 1440)}d${Math.floor((minutes % 1440) / 60) > 0 ? ` ${Math.floor((minutes % 1440) / 60)}h` : ''}`;
    return `${Math.floor(minutes / 10080)}w`;
}

export default {
    data: new SlashCommandBuilder()
        .setName('timeout')
        .setDescription('Timeout a member — they cannot send messages or join voice until it expires')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption(o =>
            o.setName('target').setDescription('Member to timeout').setRequired(true)
        )
        .addIntegerOption(o =>
            o.setName('duration').setDescription('Preset duration').setRequired(false).addChoices(...PRESET_CHOICES)
        )
        .addIntegerOption(o =>
            o.setName('custom_minutes').setDescription('Custom duration in minutes (1–40320, overrides preset)').setMinValue(1).setMaxValue(40320).setRequired(false)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for the timeout').setRequired(false).setMaxLength(500)
        )
        .addBooleanOption(o =>
            o.setName('silent').setDescription('Skip DMing the user (default: false)').setRequired(false)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const targetUser    = interaction.options.getUser('target');
            const member        = interaction.options.getMember('target');
            const preset        = interaction.options.getInteger('duration');
            const customMinutes = interaction.options.getInteger('custom_minutes');
            const reason        = interaction.options.getString('reason') ?? 'No reason provided';
            const silent        = interaction.options.getBoolean('silent') ?? false;
            const guild         = interaction.guild;

            const durationMinutes = customMinutes ?? preset;

            if (!durationMinutes) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Duration Required', description: 'Please provide a `duration` preset or a `custom_minutes` value.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (targetUser.id === interaction.user.id || targetUser.id === client.user.id) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Target', description: 'You cannot timeout yourself or the bot.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (!member) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Not in Server', description: 'That user is not in this server.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (!member.moderatable) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Cannot Timeout', description: "I can't timeout this member — their role is equal or higher than mine.", color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Warn if already timed out
            const alreadyTimed = member.isCommunicationDisabled();
            const existingExpiry = member.communicationDisabledUntil;

            const durationMs  = durationMinutes * 60 * 1000;
            const expiresAt   = new Date(Date.now() + durationMs);
            const expiresTs   = Math.floor(expiresAt.getTime() / 1000);
            const durationStr = formatMinutes(durationMinutes);

            await member.timeout(durationMs, `${interaction.user.tag}: ${reason}`);

            const caseId = await logModerationAction({
                client,
                guild,
                event: {
                    action: 'Member Timed Out',
                    target: `${targetUser.tag} (${targetUser.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason,
                    duration: durationStr,
                    metadata: {
                        userId: targetUser.id,
                        moderatorId: interaction.user.id,
                        durationMinutes,
                        timeoutEnds: expiresAt.toISOString(),
                    },
                },
            });

            // DM the user
            if (!silent) {
                await targetUser.send({
                    embeds: [createEmbed({ title: null, description: null })
                        .setColor(0xFFA500)
                        .setAuthor({
                            name: `⏱️ You have been timed out in ${guild.name}`,
                            iconURL: guild.iconURL({ size: 64 }) ?? undefined,
                        })
                        .addFields(
                            { name: '⏱️ Duration',  value: durationStr,                      inline: true  },
                            { name: '🔓 Expires',   value: `<t:${expiresTs}:F>`,              inline: true  },
                            { name: '📝 Reason',    value: reason,                            inline: false },
                            { name: '🛡️ Issued by', value: interaction.user.tag,              inline: true  },
                        )
                        .setTimestamp()
                    ],
                }).catch(() => null);
            }

            const responseEmbed = createEmbed({ title: null, description: null })
                .setColor(0xFFA500)
                .setAuthor({ name: '⏱️ Member Timed Out', iconURL: targetUser.displayAvatarURL({ size: 64 }) })
                .setThumbnail(targetUser.displayAvatarURL({ size: 128, dynamic: true }))
                .addFields(
                    { name: '👤 Member',      value: `${targetUser} (\`${targetUser.tag}\`)`,  inline: true  },
                    { name: '🔖 Case ID',     value: `\`#${caseId}\``,                          inline: true  },
                    { name: '⏱️ Duration',   value: durationStr,                                inline: true  },
                    { name: '🔓 Expires',    value: `<t:${expiresTs}:F> (<t:${expiresTs}:R>)`,  inline: false },
                    { name: '📝 Reason',     value: reason,                                     inline: false },
                    { name: '🛡️ Issued by', value: `${interaction.user}`,                       inline: true  },
                    { name: '💬 DM Sent',    value: silent ? 'No *(silent)*' : '✅ Yes',        inline: true  },
                )
                .setTimestamp();

            if (alreadyTimed && existingExpiry) {
                const prevTs = Math.floor(existingExpiry.getTime() / 1000);
                responseEmbed.addFields({
                    name: '🔄 Overrode Existing Timeout',
                    value: `Previous timeout was set to expire <t:${prevTs}:R>.`,
                    inline: false,
                });
            }

            await InteractionHelper.safeEditReply(interaction, { embeds: [responseEmbed], flags: MessageFlags.Ephemeral });

        } catch (error) {
            logger.error('Timeout command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Timeout Failed', description: error.message ?? 'Could not timeout the member.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
