import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const PRESETS = [
    { name: '🔴 Off (0s)',   value: '0' },
    { name: '⚡ 5 seconds',  value: '5' },
    { name: '⏱️ 10 seconds', value: '10' },
    { name: '🕐 30 seconds', value: '30' },
    { name: '🕐 1 minute',   value: '60' },
    { name: '🕐 5 minutes',  value: '300' },
    { name: '🕐 10 minutes', value: '600' },
    { name: '🕐 1 hour',     value: '3600' },
    { name: '🕐 6 hours',    value: '21600' },
];

function formatDuration(secs) {
    if (secs === 0)       return 'Off';
    if (secs < 60)        return `${secs}s`;
    if (secs < 3600)      return `${Math.floor(secs / 60)}m ${secs % 60 > 0 ? `${secs % 60}s` : ''}`.trim();
    if (secs < 86400)     return `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60) > 0 ? `${Math.floor((secs % 3600) / 60)}m` : ''}`.trim();
    return `${secs}s`;
}

export default {
    data: new SlashCommandBuilder()
        .setName('slowmode')
        .setDescription('Set or clear slowmode on a channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .setDMPermission(false)
        .addStringOption(opt =>
            opt.setName('duration')
                .setDescription('Pick a preset duration')
                .setRequired(false)
                .addChoices(...PRESETS)
        )
        .addIntegerOption(opt =>
            opt.setName('seconds')
                .setDescription('Custom duration in seconds (0–21600, overrides preset)')
                .setMinValue(0)
                .setMaxValue(21600)
                .setRequired(false)
        )
        .addChannelOption(opt =>
            opt.setName('channel')
                .setDescription('Channel to apply slowmode to (defaults to current channel)')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum)
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName('reason')
                .setDescription('Reason for setting slowmode (logged)')
                .setRequired(false)
        ),

    async execute(interaction, _config, _client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const targetChannel = interaction.options.getChannel('channel') ?? interaction.channel;
            const preset        = interaction.options.getString('duration');
            const custom        = interaction.options.getInteger('seconds');
            const reason        = interaction.options.getString('reason') ?? 'No reason provided';

            // Custom seconds takes priority over preset
            let seconds;
            if (custom !== null) {
                seconds = custom;
            } else if (preset !== null) {
                seconds = parseInt(preset, 10);
            } else {
                // No option given — show current slowmode
                const current = targetChannel.rateLimitPerUser ?? 0;
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '⏱️ Current Slowmode',
                        description: `${targetChannel}: **${current === 0 ? 'Off' : formatDuration(current)}**\n\nProvide a \`duration\` or \`seconds\` to change it.`,
                        color: 'info',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Bot permission check on target channel
            const botPerms = targetChannel.permissionsFor(interaction.guild.members.me);
            if (!botPerms?.has(PermissionFlagsBits.ManageChannels)) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '❌ Missing Permission',
                        description: `I need **Manage Channel** permission in ${targetChannel}.`,
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const previous = targetChannel.rateLimitPerUser ?? 0;
            await targetChannel.setRateLimitPerUser(seconds, `${interaction.user.tag}: ${reason}`);

            const isOff  = seconds === 0;
            const label  = isOff ? 'Slowmode Disabled' : 'Slowmode Updated';
            const icon   = isOff ? '🟢' : '⏱️';
            const colour = isOff ? 'success' : 'info';

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: `${icon} ${label}`,
                    description: isOff
                        ? `Slowmode removed from ${targetChannel}.`
                        : `Slowmode in ${targetChannel} set to **${formatDuration(seconds)}**.`,
                    color: colour,
                }).addFields(
                    { name: '📍 Channel',   value: `${targetChannel}`,            inline: true },
                    { name: '⏪ Previous',  value: formatDuration(previous),       inline: true },
                    { name: '⏩ New',       value: formatDuration(seconds),        inline: true },
                    { name: '📝 Reason',    value: reason,                         inline: false },
                    { name: '🛡️ Set by',   value: `${interaction.user}`,          inline: true },
                )],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('Slowmode set', {
                guildId: interaction.guildId,
                channelId: targetChannel.id,
                previous,
                seconds,
                moderatorId: interaction.user.id,
            });

        } catch (error) {
            logger.error('Slowmode command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not update slowmode.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
