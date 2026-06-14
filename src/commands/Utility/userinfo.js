import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const USER_FLAG_LABELS = {
    Staff:                        '🛡️ Discord Staff',
    Partner:                      '🤝 Partnered Server Owner',
    Hypesquad:                    '🏅 HypeSquad Events',
    BugHunterLevel1:              '🐛 Bug Hunter Level 1',
    BugHunterLevel2:              '🐛 Bug Hunter Level 2',
    HypeSquadOnlineHouse1:        '🏠 House Bravery',
    HypeSquadOnlineHouse2:        '🏠 House Brilliance',
    HypeSquadOnlineHouse3:        '🏠 House Balance',
    PremiumEarlySupporter:        '⭐ Early Supporter',
    VerifiedDeveloper:            '🤖 Verified Bot Developer',
    CertifiedModerator:           '🔨 Discord Certified Moderator',
    ActiveDeveloper:              '💻 Active Developer',
};

const KEY_PERMISSIONS = [
    ['Administrator',          '👑 Administrator'],
    ['ManageGuild',            '🏛️ Manage Server'],
    ['ManageRoles',            '🎭 Manage Roles'],
    ['ManageChannels',         '📁 Manage Channels'],
    ['ManageMessages',         '✉️ Manage Messages'],
    ['ManageNicknames',        '📝 Manage Nicknames'],
    ['BanMembers',             '🔨 Ban Members'],
    ['KickMembers',            '👢 Kick Members'],
    ['ModerateMembers',        '⏱️ Timeout Members'],
    ['MentionEveryone',        '📣 Mention Everyone'],
    ['ManageWebhooks',         '🔗 Manage Webhooks'],
    ['ViewAuditLog',           '📋 View Audit Log'],
];

function formatDate(date) {
    const ts = Math.floor(date.getTime() / 1000);
    return `<t:${ts}:F> (<t:${ts}:R>)`;
}

function accountAgeDays(date) {
    return Math.floor((Date.now() - date.getTime()) / 86_400_000);
}

async function getJoinPosition(guild, member) {
    try {
        const members = await guild.members.fetch();
        const sorted = [...members.values()]
            .filter(m => m.joinedAt)
            .sort((a, b) => a.joinedAt - b.joinedAt);
        const pos = sorted.findIndex(m => m.id === member.id);
        return pos === -1 ? null : pos + 1;
    } catch {
        return null;
    }
}

export default {
    data: new SlashCommandBuilder()
        .setName('userinfo')
        .setDescription('Display a detailed profile card for a server member')
        .addUserOption(option =>
            option
                .setName('target')
                .setDescription('The user to inspect (defaults to you)')
        ),

    async execute(interaction) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn('UserInfo defer failed', { userId: interaction.user.id });
            return;
        }

        try {
            const user = interaction.options.getUser('target') || interaction.user;
            const member = interaction.guild?.members.cache.get(user.id)
                ?? await interaction.guild?.members.fetch(user.id).catch(() => null);

            // Fetch full user for banner
            const fullUser = await user.fetch().catch(() => user);

            // ── Timestamps ──────────────────────────────────────────────
            const createdAt   = formatDate(user.createdAt);
            const createdAge  = accountAgeDays(user.createdAt);
            const joinedAt    = member?.joinedAt ? formatDate(member.joinedAt) : null;
            const joinedAge   = member?.joinedAt ? accountAgeDays(member.joinedAt) : null;

            // ── Roles ────────────────────────────────────────────────────
            const roles = member
                ? [...member.roles.cache.values()]
                    .filter(r => r.id !== interaction.guild.id)
                    .sort((a, b) => b.position - a.position)
                : [];
            const roleCount = roles.length;
            const roleList  = roleCount > 0
                ? roles.slice(0, 15).map(r => `<@&${r.id}>`).join(' ') +
                  (roleCount > 15 ? ` +${roleCount - 15} more` : '')
                : 'None';

            // ── Badges / Flags ───────────────────────────────────────────
            const flagBits  = fullUser.flags?.toArray() ?? [];
            const badges    = flagBits
                .filter(f => USER_FLAG_LABELS[f])
                .map(f => USER_FLAG_LABELS[f]);

            // ── Boost ────────────────────────────────────────────────────
            const boosting = member?.premiumSince
                ? `Since ${formatDate(member.premiumSince)}`
                : null;

            // ── Key Permissions ──────────────────────────────────────────
            const perms = member?.permissions;
            const keyPerms = perms
                ? KEY_PERMISSIONS
                    .filter(([flag]) => perms.has(flag))
                    .map(([, label]) => label)
                : [];

            // ── Join Position ─────────────────────────────────────────────
            const joinPos = member ? await getJoinPosition(interaction.guild, member) : null;

            // ── Build embed ──────────────────────────────────────────────
            const embed = createEmbed({
                title: null,
                description: null,
            })
                .setAuthor({
                    name: `${user.displayName ?? user.username}${user.bot ? ' 🤖' : ''}`,
                    iconURL: user.displayAvatarURL({ size: 64 }),
                })
                .setThumbnail(user.displayAvatarURL({ size: 256, dynamic: true }))
                .setColor(member?.displayHexColor && member.displayHexColor !== '#000000'
                    ? member.displayHexColor
                    : 0x5865F2)
                .addFields(
                    // Row 1 — Identity
                    { name: '🪪 Username',  value: `\`${user.tag}\``,   inline: true },
                    { name: '🆔 User ID',   value: `\`${user.id}\``,    inline: true },
                    { name: '👤 Nickname',  value: member?.nickname ? `\`${member.nickname}\`` : '—', inline: true },

                    // Row 2 — Account age
                    { name: '📅 Account Created', value: `${createdAt}\n\`${createdAge.toLocaleString()} days ago\``, inline: false },
                );

            if (joinedAt) {
                embed.addFields({
                    name: `📥 Joined Server${joinPos ? ` (member #${joinPos.toLocaleString()})` : ''}`,
                    value: `${joinedAt}\n\`${joinedAge.toLocaleString()} days ago\``,
                    inline: false,
                });
            }

            if (boosting) {
                embed.addFields({ name: '💎 Server Boosting', value: boosting, inline: false });
            }

            if (badges.length > 0) {
                embed.addFields({ name: '🏅 Badges', value: badges.join('\n'), inline: false });
            }

            if (keyPerms.length > 0) {
                const chunks = [];
                for (let i = 0; i < keyPerms.length; i += 3) {
                    chunks.push(keyPerms.slice(i, i + 3).join('  '));
                }
                embed.addFields({ name: '🔑 Key Permissions', value: chunks.join('\n'), inline: false });
            }

            if (roleCount > 0) {
                embed.addFields({
                    name: `🎭 Roles (${roleCount})`,
                    value: roleList,
                    inline: false,
                });
            }

            // Banner image at bottom if they have one
            if (fullUser.bannerURL) {
                const bannerUrl = fullUser.bannerURL({ size: 1024, dynamic: true });
                if (bannerUrl) embed.setImage(bannerUrl);
            }

            embed.setFooter({ text: `Requested by ${interaction.user.tag}` }).setTimestamp();

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

            logger.info('UserInfo command executed', {
                userId: interaction.user.id,
                targetUserId: user.id,
                guildId: interaction.guildId,
            });
        } catch (error) {
            logger.error('UserInfo command failed', {
                error: error.message,
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            try {
                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: 'Error', description: 'Could not fetch user information.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            } catch (replyError) {
                logger.error('Failed to send error reply:', replyError);
            }
        }
    },
};
