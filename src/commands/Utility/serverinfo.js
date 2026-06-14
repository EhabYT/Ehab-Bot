import { SlashCommandBuilder, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const BOOST_TIER = {
    0: 'No Tier',
    1: '🥉 Tier 1',
    2: '🥈 Tier 2',
    3: '🥇 Tier 3',
};

const VERIFICATION_LEVEL = {
    0: 'None',
    1: 'Low — verified email',
    2: 'Medium — registered 5+ min',
    3: 'High — member 10+ min',
    4: 'Highest — verified phone',
};

const CONTENT_FILTER = {
    0: 'Disabled',
    1: 'Members without roles',
    2: 'All members',
};

const NOTABLE_FEATURES = {
    COMMUNITY:                    '🌐 Community Server',
    PARTNERED:                    '🤝 Discord Partner',
    VERIFIED:                     '✅ Verified',
    DISCOVERABLE:                 '🔍 Server Discovery',
    FEATURABLE:                   '⭐ Featurable',
    WELCOME_SCREEN_ENABLED:       '👋 Welcome Screen',
    MEMBER_VERIFICATION_GATE_ENABLED: '🚪 Membership Screening',
    NEWS:                         '📰 Announcement Channels',
    ANIMATED_ICON:                '🎞️ Animated Icon',
    BANNER:                       '🖼️ Server Banner',
    INVITE_SPLASH:                '🌊 Invite Splash',
    VANITY_URL:                   '🔗 Vanity URL',
    ROLE_ICONS:                   '🎭 Role Icons',
    THREADS_ENABLED:              '🧵 Threads',
    TICKETED_EVENTS_ENABLED:      '🎟️ Ticketed Events',
};

function formatDate(date) {
    const ts = Math.floor(date.getTime() / 1000);
    return `<t:${ts}:F> (<t:${ts}:R>)`;
}

function ageDays(date) {
    return Math.floor((Date.now() - date.getTime()) / 86_400_000);
}

export default {
    data: new SlashCommandBuilder()
        .setName('serverinfo')
        .setDescription('Display a detailed profile card for this server'),

    async execute(interaction) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn('ServerInfo defer failed', { userId: interaction.user.id });
            return;
        }

        try {
            const guild = interaction.guild;

            // Fetch full guild data (for banner, splash, etc.)
            const fullGuild = await guild.fetch().catch(() => guild);
            const owner     = await guild.fetchOwner().catch(() => null);

            // ── Member breakdown ─────────────────────────────────────────
            const members   = guild.members.cache;
            const humans    = members.filter(m => !m.user.bot).size;
            const bots      = members.filter(m => m.user.bot).size;
            const fetched   = members.size;
            // memberCount is the authoritative total from Discord
            const total     = guild.memberCount;

            // ── Channel breakdown ────────────────────────────────────────
            const channels   = guild.channels.cache;
            const textCh     = channels.filter(c => c.type === ChannelType.GuildText).size;
            const voiceCh    = channels.filter(c => c.type === ChannelType.GuildVoice).size;
            const categories = channels.filter(c => c.type === ChannelType.GuildCategory).size;
            const stageCh    = channels.filter(c => c.type === ChannelType.GuildStageVoice).size;
            const forumCh    = channels.filter(c => c.type === ChannelType.GuildForum).size;
            const announceCh = channels.filter(c => c.type === ChannelType.GuildAnnouncement).size;

            // ── Roles ────────────────────────────────────────────────────
            const roles        = [...guild.roles.cache.values()]
                .filter(r => r.id !== guild.id)
                .sort((a, b) => b.position - a.position);
            const topRoles     = roles.slice(0, 10).map(r => `<@&${r.id}>`).join(' ');
            const moreRoles    = roles.length > 10 ? ` +${roles.length - 10} more` : '';

            // ── Features ─────────────────────────────────────────────────
            const features = (fullGuild.features ?? [])
                .filter(f => NOTABLE_FEATURES[f])
                .map(f => NOTABLE_FEATURES[f]);

            // ── Boost ────────────────────────────────────────────────────
            const boostTier  = BOOST_TIER[guild.premiumTier] ?? `Tier ${guild.premiumTier}`;
            const boostCount = guild.premiumSubscriptionCount ?? 0;

            // ── Emojis & Stickers ─────────────────────────────────────────
            const emojiCount   = guild.emojis.cache.size;
            const stickerCount = guild.stickers?.cache.size ?? 0;

            // ── Age ──────────────────────────────────────────────────────
            const createdAt  = formatDate(guild.createdAt);
            const age        = ageDays(guild.createdAt);

            // ── Build embed ──────────────────────────────────────────────
            const embed = createEmbed({ title: null, description: null })
                .setAuthor({
                    name: guild.name,
                    iconURL: guild.iconURL({ size: 64 }) ?? undefined,
                })
                .setThumbnail(guild.iconURL({ size: 256, dynamic: true }))
                .setColor(0x5865F2);

            // Server description
            if (fullGuild.description) {
                embed.setDescription(`*${fullGuild.description}*`);
            }

            // Row 1 — Identity
            embed.addFields(
                { name: '🆔 Server ID',    value: `\`${guild.id}\``,                                                 inline: true },
                { name: '👑 Owner',         value: owner ? `<@${owner.id}>` : '—',                                   inline: true },
                { name: '🌍 Region',        value: guild.preferredLocale ?? '—',                                      inline: true },
            );

            // Row 2 — Created
            embed.addFields(
                { name: '📅 Created',       value: `${createdAt}\n\`${age.toLocaleString()} days old\``,             inline: false },
            );

            // Row 3 — Members
            embed.addFields(
                { name: '👥 Total Members', value: `\`${total.toLocaleString()}\``,                                  inline: true },
                { name: '🧑 Humans',         value: `\`${humans.toLocaleString()}\``,                                 inline: true },
                { name: '🤖 Bots',           value: `\`${bots.toLocaleString()}\``,                                  inline: true },
            );

            // Row 4 — Channels
            embed.addFields({
                name: '📁 Channels',
                value: [
                    `📝 Text: \`${textCh}\``,
                    `🔊 Voice: \`${voiceCh}\``,
                    `📂 Categories: \`${categories}\``,
                    announceCh  ? `📣 Announcements: \`${announceCh}\`` : null,
                    stageCh     ? `🎙️ Stages: \`${stageCh}\`` : null,
                    forumCh     ? `🧵 Forums: \`${forumCh}\`` : null,
                ].filter(Boolean).join('  ·  '),
                inline: false,
            });

            // Row 5 — Boost
            embed.addFields({
                name: '💎 Boost Status',
                value: `${boostTier} · \`${boostCount}\` boost${boostCount !== 1 ? 's' : ''}`,
                inline: true,
            });

            // Row 6 — Emojis & Stickers
            embed.addFields({
                name: '😄 Emojis / Stickers',
                value: `\`${emojiCount}\` emojis · \`${stickerCount}\` stickers`,
                inline: true,
            });

            // Row 7 — Roles
            if (roles.length > 0) {
                embed.addFields({
                    name: `🎭 Roles (${roles.length})`,
                    value: topRoles + moreRoles,
                    inline: false,
                });
            }

            // Row 8 — Security
            embed.addFields(
                {
                    name: '🔒 Verification',
                    value: VERIFICATION_LEVEL[guild.verificationLevel] ?? `Level ${guild.verificationLevel}`,
                    inline: true,
                },
                {
                    name: '🛡️ Content Filter',
                    value: CONTENT_FILTER[guild.explicitContentFilter] ?? '—',
                    inline: true,
                },
            );

            // Row 9 — Features (only if any notable ones)
            if (features.length > 0) {
                embed.addFields({
                    name: '✨ Features',
                    value: features.join('\n'),
                    inline: false,
                });
            }

            // Vanity URL
            if (fullGuild.vanityURLCode) {
                embed.addFields({
                    name: '🔗 Vanity URL',
                    value: `discord.gg/${fullGuild.vanityURLCode}`,
                    inline: true,
                });
            }

            // Server banner as image
            const bannerUrl = fullGuild.bannerURL?.({ size: 1024 });
            if (bannerUrl) embed.setImage(bannerUrl);

            // Invite splash as image if no banner
            const splashUrl = !bannerUrl && fullGuild.splashURL?.({ size: 1024 });
            if (splashUrl) embed.setImage(splashUrl);

            embed.setFooter({ text: `Requested by ${interaction.user.tag}` }).setTimestamp();

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

            logger.info('ServerInfo command executed', {
                userId: interaction.user.id,
                guildId: guild.id,
                guildName: guild.name,
                memberCount: guild.memberCount,
            });
        } catch (error) {
            logger.error('ServerInfo command failed', {
                error: error.message,
                stack: error.stack,
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            try {
                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: 'Error', description: 'Could not fetch server information.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            } catch (replyError) {
                logger.error('Failed to send error reply:', replyError);
            }
        }
    },
};
