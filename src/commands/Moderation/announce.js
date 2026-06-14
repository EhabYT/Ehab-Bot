import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ChannelType,
    EmbedBuilder,
} from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const COLOR_MAP = {
    blurple: 0x5865F2,
    red:     0xED4245,
    green:   0x57F287,
    yellow:  0xFEE75C,
    blue:    0x3498DB,
    purple:  0x9B59B6,
    orange:  0xFFA500,
    white:   0xFFFFFF,
    black:   0x23272A,
};

function isValidUrl(str) {
    try { new URL(str); return true; } catch { return false; }
}

function isValidHex(str) {
    return /^#?[0-9A-Fa-f]{6}$/.test(str.trim());
}

function resolveColor(input) {
    if (!input) return 0x5865F2;
    const lower = input.toLowerCase().trim();
    if (COLOR_MAP[lower]) return COLOR_MAP[lower];
    if (isValidHex(lower)) {
        return parseInt(lower.replace('#', ''), 16);
    }
    return 0x5865F2;
}

export default {
    data: new SlashCommandBuilder()
        .setName('announce')
        .setDescription('Post a formatted announcement embed to a channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .setDMPermission(false)
        .addChannelOption(opt =>
            opt.setName('channel')
                .setDescription('Channel to post the announcement in')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName('title')
                .setDescription('Announcement title')
                .setMaxLength(256)
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName('message')
                .setDescription('Main announcement body (supports \\n for new lines)')
                .setMaxLength(2000)
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName('color')
                .setDescription('Embed colour — name (red/green/blue/etc.) or hex (#FF5733)')
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName('image')
                .setDescription('URL of a large image to attach at the bottom of the embed')
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName('thumbnail')
                .setDescription('URL of a small thumbnail image (top-right corner)')
                .setRequired(false)
        )
        .addRoleOption(opt =>
            opt.setName('ping')
                .setDescription('Role to ping alongside the announcement')
                .setRequired(false)
        )
        .addBooleanOption(opt =>
            opt.setName('everyone')
                .setDescription('Ping @everyone with the announcement (requires mention perms)')
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName('footer')
                .setDescription('Custom footer text (defaults to server name)')
                .setMaxLength(2048)
                .setRequired(false)
        ),

    async execute(interaction, _config, _client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const targetChannel = interaction.options.getChannel('channel');
            const title         = interaction.options.getString('title');
            const message       = interaction.options.getString('message').replace(/\\n/g, '\n');
            const colorInput    = interaction.options.getString('color') ?? null;
            const imageUrl      = interaction.options.getString('image') ?? null;
            const thumbUrl      = interaction.options.getString('thumbnail') ?? null;
            const pingRole      = interaction.options.getRole('ping') ?? null;
            const pingEveryone  = interaction.options.getBoolean('everyone') ?? false;
            const footerText    = interaction.options.getString('footer') ?? interaction.guild.name;

            // Validate URLs
            if (imageUrl && !isValidUrl(imageUrl)) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Image URL', description: 'The image URL you provided is not valid.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (thumbUrl && !isValidUrl(thumbUrl)) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Thumbnail URL', description: 'The thumbnail URL you provided is not valid.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Bot permission check
            const botPerms = targetChannel.permissionsFor(interaction.guild.members.me);
            if (!botPerms?.has(['SendMessages', 'EmbedLinks'])) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Missing Permissions', description: `I need **Send Messages** and **Embed Links** in ${targetChannel}.`, color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            if (pingEveryone && !botPerms?.has('MentionEveryone')) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Missing Permissions', description: `I don't have **Mention Everyone** permission in ${targetChannel}.`, color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const color = resolveColor(colorInput);

            const announcementEmbed = new EmbedBuilder()
                .setColor(color)
                .setTitle(title)
                .setDescription(message)
                .setFooter({
                    text: footerText,
                    iconURL: interaction.guild.iconURL({ size: 64 }) ?? undefined,
                })
                .setTimestamp();

            if (imageUrl)  announcementEmbed.setImage(imageUrl);
            if (thumbUrl)  announcementEmbed.setThumbnail(thumbUrl);

            // Build content string for pings
            const pings = [];
            if (pingEveryone) pings.push('@everyone');
            if (pingRole)     pings.push(`<@&${pingRole.id}>`);
            const content = pings.length > 0 ? pings.join(' ') : undefined;

            await targetChannel.send({ content, embeds: [announcementEmbed], allowedMentions: { parse: ['everyone', 'roles'] } });

            logger.info('Announcement posted', {
                guildId: interaction.guildId,
                channelId: targetChannel.id,
                userId: interaction.user.id,
                title,
            });

            const isSame = targetChannel.id === interaction.channelId;
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: '📢 Announcement Posted',
                    description: isSame
                        ? 'Your announcement has been posted above.'
                        : `Your announcement has been posted in ${targetChannel}.`,
                    color: 'success',
                })],
                flags: MessageFlags.Ephemeral,
            });

        } catch (error) {
            logger.error('Announce command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not post the announcement.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
