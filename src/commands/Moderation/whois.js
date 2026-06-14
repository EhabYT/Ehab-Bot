import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { WarningService } from '../../services/warningService.js';
import { getModerationCases } from '../../utils/moderation.js';

const ACTION_EMOJI = {
    'Member Banned':    '🔨',
    'Member Kicked':    '👢',
    'Member Timed Out': '⏱️',
    'Member Unbanned':  '🔓',
    'Member Untimeouted': '✅',
    'User Warned':      '⚠️',
};

const ACTION_SHORT = {
    'Member Banned':    'Ban',
    'Member Kicked':    'Kick',
    'Member Timed Out': 'Timeout',
    'Member Unbanned':  'Unban',
    'Member Untimeouted': 'Untimeout',
    'User Warned':      'Warn',
};

function ts(date) {
    const unix = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${unix}:R>`;
}

function fullTs(date) {
    const unix = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${unix}:F>`;
}

function ageDays(date) {
    return Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000);
}

function truncate(str, max = 60) {
    if (!str) return '*No reason provided*';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

export default {
    data: new SlashCommandBuilder()
        .setName('whois')
        .setDescription('View a user\'s full moderation history and profile (staff only)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption(option =>
            option
                .setName('target')
                .setDescription('The user to look up')
                .setRequired(true)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) {
            logger.warn('Whois defer failed', { userId: interaction.user.id });
            return;
        }

        try {
            const user   = interaction.options.getUser('target');
            const guild  = interaction.guild;
            const member = guild.members.cache.get(user.id)
                ?? await guild.members.fetch(user.id).catch(() => null);

            const guildId = guild.id;
            const userId  = user.id;

            // ── Fetch data in parallel ────────────────────────────────────
            const [warnings, allCases] = await Promise.all([
                WarningService.getWarnings(guildId, userId),
                getModerationCases(guildId, { userId, limit: 50 }),
            ]);

            // ── Count by type ─────────────────────────────────────────────
            const bans      = allCases.filter(c => c.action === 'Member Banned').length;
            const kicks     = allCases.filter(c => c.action === 'Member Kicked').length;
            const timeouts  = allCases.filter(c => c.action === 'Member Timed Out').length;
            const warnCount = warnings.length;
            const totalActs = allCases.length;

            // ── Identity ──────────────────────────────────────────────────
            const createdTs  = Math.floor(user.createdAt.getTime() / 1000);
            const joinedTs   = member?.joinedAt ? Math.floor(member.joinedAt.getTime() / 1000) : null;
            const accountAge = ageDays(user.createdAt);
            const joinAge    = member?.joinedAt ? ageDays(member.joinedAt) : null;

            // Timeout status
            const timedOutUntil = member?.communicationDisabledUntil;
            const isTimedOut    = timedOutUntil && timedOutUntil > new Date();

            // Roles
            const roles = member
                ? [...member.roles.cache.values()]
                    .filter(r => r.id !== guild.id)
                    .sort((a, b) => b.position - a.position)
                : [];
            const topRoles = roles.length > 0
                ? roles.slice(0, 8).map(r => `<@&${r.id}>`).join(' ') +
                  (roles.length > 8 ? ` +${roles.length - 8} more` : '')
                : 'None';

            // ── Danger colour based on history ─────────────────────────────
            let colour = 0x5865F2;
            if (bans > 0)               colour = 0xED4245; // red
            else if (kicks > 0 || timeouts > 0) colour = 0xFEE75C; // yellow
            else if (warnCount > 0)     colour = 0xFFA500; // orange
            else                        colour = 0x57F287; // green — clean

            // ── Build embed ───────────────────────────────────────────────
            const embed = createEmbed({ title: null, description: null })
                .setColor(colour)
                .setAuthor({
                    name: `🔍 Moderation Profile — ${user.tag}${user.bot ? ' 🤖' : ''}`,
                    iconURL: user.displayAvatarURL({ size: 64 }),
                })
                .setThumbnail(user.displayAvatarURL({ size: 256, dynamic: true }));

            // ── Section 1: Identity ────────────────────────────────────────
            embed.addFields(
                { name: '🪪 Username',   value: `\`${user.tag}\``,   inline: true },
                { name: '🆔 User ID',    value: `\`${userId}\``,      inline: true },
                { name: '🤖 Bot',        value: user.bot ? 'Yes' : 'No', inline: true },
                {
                    name: '📅 Account Created',
                    value: `<t:${createdTs}:F> (<t:${createdTs}:R>)\n\`${accountAge.toLocaleString()} days old\``,
                    inline: false,
                },
            );

            if (joinedTs) {
                embed.addFields({
                    name: '📥 Joined Server',
                    value: `<t:${joinedTs}:F> (<t:${joinedTs}:R>)\n\`${joinAge.toLocaleString()} days ago\``,
                    inline: false,
                });
            }

            if (member?.nickname) {
                embed.addFields({ name: '📝 Nickname', value: `\`${member.nickname}\``, inline: true });
            }

            if (isTimedOut) {
                embed.addFields({
                    name: '⏱️ Currently Timed Out',
                    value: `Expires ${ts(timedOutUntil)} (${fullTs(timedOutUntil)})`,
                    inline: false,
                });
            }

            // ── Section 2: Moderation Summary ──────────────────────────────
            embed.addFields({
                name: '📊 Moderation Summary',
                value: [
                    `⚠️ Warnings: \`${warnCount}\``,
                    `🔨 Bans: \`${bans}\``,
                    `👢 Kicks: \`${kicks}\``,
                    `⏱️ Timeouts: \`${timeouts}\``,
                    `📋 Total Actions: \`${totalActs}\``,
                ].join('  ·  '),
                inline: false,
            });

            // ── Section 3: Active Warnings ─────────────────────────────────
            if (warnCount > 0) {
                const recent = warnings.slice(-5).reverse();
                const warnLines = await Promise.all(recent.map(async (w, i) => {
                    const modUser = await client.users.fetch(w.moderatorId).catch(() => null);
                    const modTag  = modUser ? modUser.tag : `\`${w.moderatorId}\``;
                    const when    = ts(w.timestamp);
                    return `**${i + 1}.** ${truncate(w.reason)} — by **${modTag}** ${when}`;
                }));

                const headerExtra = warnCount > 5 ? ` *(showing last 5 of ${warnCount})*` : '';
                embed.addFields({
                    name: `⚠️ Active Warnings${headerExtra}`,
                    value: warnLines.join('\n') || 'None',
                    inline: false,
                });
            } else {
                embed.addFields({ name: '⚠️ Warnings', value: '`No warnings on record`', inline: false });
            }

            // ── Section 4: Recent Cases ────────────────────────────────────
            const nonWarnCases = allCases.filter(c => c.action !== 'User Warned');
            if (nonWarnCases.length > 0) {
                const recentCases = nonWarnCases.slice(0, 5);
                const caseLines = recentCases.map((c, i) => {
                    const emoji   = ACTION_EMOJI[c.action] ?? '📋';
                    const short   = ACTION_SHORT[c.action] ?? c.action;
                    const when    = c.createdAt ? ts(c.createdAt) : '—';
                    const reason  = truncate(c.reason);
                    const caseNum = c.caseId ? ` *(#${c.caseId})*` : '';
                    return `**${i + 1}.** ${emoji} **${short}**${caseNum} — ${reason} ${when}`;
                });

                const moreText = nonWarnCases.length > 5
                    ? `\n*+${nonWarnCases.length - 5} more — use \`/cases user:@${user.username}\` to see all*`
                    : '';

                embed.addFields({
                    name: `📋 Recent Cases *(${nonWarnCases.length} total)*`,
                    value: caseLines.join('\n') + moreText,
                    inline: false,
                });
            } else {
                embed.addFields({ name: '📋 Cases', value: '`No moderation cases on record`', inline: false });
            }

            // ── Section 5: Roles ───────────────────────────────────────────
            if (roles.length > 0) {
                embed.addFields({
                    name: `🎭 Roles (${roles.length})`,
                    value: topRoles,
                    inline: false,
                });
            }

            embed
                .setFooter({ text: `Requested by ${interaction.user.tag}` })
                .setTimestamp();

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('Whois command executed', {
                requesterId: interaction.user.id,
                targetUserId: userId,
                guildId,
                warnCount,
                totalCases: totalActs,
            });

        } catch (error) {
            logger.error('Whois command failed', {
                error: error.message,
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            try {
                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: 'Error',
                        description: 'Could not fetch moderation history for this user.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            } catch (replyError) {
                logger.error('Failed to send error reply:', replyError);
            }
        }
    },
};
