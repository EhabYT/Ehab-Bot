import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getModerationCases } from '../../utils/moderation.js';

const MEDALS = ['🥇', '🥈', '🥉'];
const RANK_EMOJI = (i) => MEDALS[i] ?? `**${i + 1}.**`;

const ACTION_SHORT = {
    'Member Banned':      'Ban',
    'Member Kicked':      'Kick',
    'Member Timed Out':   'Timeout',
    'Member Unbanned':    'Unban',
    'Member Untimeouted': 'Untimeout',
    'User Warned':        'Warn',
};

function bar(value, max, length = 12) {
    if (max === 0) return '░'.repeat(length);
    const filled = Math.round((value / max) * length);
    return '█'.repeat(filled) + '░'.repeat(length - filled);
}

function ts(date) {
    const unix = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${unix}:R>`;
}

export default {
    data: new SlashCommandBuilder()
        .setName('modstats')
        .setDescription('Server-wide moderation leaderboard — ranked by total actions')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addStringOption(option =>
            option
                .setName('period')
                .setDescription('Time window to count actions in (default: all time)')
                .setRequired(false)
                .addChoices(
                    { name: '📅 Last 7 days',  value: '7' },
                    { name: '📅 Last 30 days', value: '30' },
                    { name: '📅 Last 90 days', value: '90' },
                    { name: '📆 All time',     value: 'all' },
                )
        )
        .addStringOption(option =>
            option
                .setName('filter')
                .setDescription('Only count a specific action type')
                .setRequired(false)
                .addChoices(
                    { name: '🔨 Bans',       value: 'Member Banned' },
                    { name: '👢 Kicks',      value: 'Member Kicked' },
                    { name: '⏱️ Timeouts',   value: 'Member Timed Out' },
                    { name: '⚠️ Warnings',   value: 'User Warned' },
                    { name: '🔓 Unbans',     value: 'Member Unbanned' },
                    { name: '✅ Untimeouts', value: 'Member Untimeouted' },
                )
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn('Modstats defer failed', { userId: interaction.user.id });
            return;
        }

        try {
            const periodStr   = interaction.options.getString('period') ?? 'all';
            const filterAction = interaction.options.getString('filter') ?? null;
            const guildId     = interaction.guild.id;

            // ── Determine cutoff timestamp ────────────────────────────────
            let cutoff = null;
            if (periodStr !== 'all') {
                const days = parseInt(periodStr, 10);
                cutoff = new Date(Date.now() - days * 86_400_000);
            }

            // ── Fetch all cases (up to 1000) ──────────────────────────────
            const fetchFilters = { limit: 1000 };
            if (filterAction) fetchFilters.action = filterAction;
            const allCases = await getModerationCases(guildId, fetchFilters);

            // ── Apply time window ─────────────────────────────────────────
            const cases = cutoff
                ? allCases.filter(c => c.createdAt && new Date(c.createdAt) >= cutoff)
                : allCases;

            // ── Aggregate by moderator ─────────────────────────────────────
            const modMap = new Map();

            for (const c of cases) {
                const modId = c.moderatorId;
                if (!modId) continue;

                if (!modMap.has(modId)) {
                    modMap.set(modId, {
                        bans: 0, kicks: 0, timeouts: 0,
                        warns: 0, unbans: 0, untimeouts: 0,
                        total: 0, latest: null,
                    });
                }

                const entry = modMap.get(modId);
                entry.total++;

                if (!entry.latest || (c.createdAt && new Date(c.createdAt) > new Date(entry.latest))) {
                    entry.latest = c.createdAt;
                }

                switch (c.action) {
                    case 'Member Banned':      entry.bans++;       break;
                    case 'Member Kicked':      entry.kicks++;      break;
                    case 'Member Timed Out':   entry.timeouts++;   break;
                    case 'User Warned':        entry.warns++;      break;
                    case 'Member Unbanned':    entry.unbans++;     break;
                    case 'Member Untimeouted': entry.untimeouts++; break;
                }
            }

            // ── Sort descending by total ───────────────────────────────────
            const ranked = [...modMap.entries()]
                .sort((a, b) => b[1].total - a[1].total)
                .slice(0, 15);

            // ── Resolve usernames in parallel ──────────────────────────────
            const resolvedUsers = await Promise.all(
                ranked.map(([modId]) =>
                    client.users.fetch(modId).catch(() => null)
                )
            );

            // ── Server totals ──────────────────────────────────────────────
            const serverTotals = { bans: 0, kicks: 0, timeouts: 0, warns: 0, unbans: 0, untimeouts: 0 };
            for (const c of cases) {
                switch (c.action) {
                    case 'Member Banned':      serverTotals.bans++;       break;
                    case 'Member Kicked':      serverTotals.kicks++;      break;
                    case 'Member Timed Out':   serverTotals.timeouts++;   break;
                    case 'User Warned':        serverTotals.warns++;      break;
                    case 'Member Unbanned':    serverTotals.unbans++;     break;
                    case 'Member Untimeouted': serverTotals.untimeouts++; break;
                }
            }
            const serverTotal = cases.length;
            const activeMods  = modMap.size;

            // ── Period label ───────────────────────────────────────────────
            const periodLabel = periodStr === 'all'
                ? 'All Time'
                : `Last ${periodStr} Days`;

            const filterLabel = filterAction
                ? ` · Filtered: ${ACTION_SHORT[filterAction] ?? filterAction}s only`
                : '';

            // ── Build embed ────────────────────────────────────────────────
            const embed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({
                    name: `🛡️ Moderation Leaderboard — ${interaction.guild.name}`,
                    iconURL: interaction.guild.iconURL({ size: 64 }) ?? undefined,
                })
                .setThumbnail(interaction.guild.iconURL({ size: 128 }) ?? null);

            // Server summary strip
            embed.addFields({
                name: `📊 Server Totals — ${periodLabel}${filterLabel}`,
                value: [
                    `🔨 Bans: \`${serverTotals.bans}\``,
                    `👢 Kicks: \`${serverTotals.kicks}\``,
                    `⏱️ Timeouts: \`${serverTotals.timeouts}\``,
                    `⚠️ Warns: \`${serverTotals.warns}\``,
                    `🔓 Unbans: \`${serverTotals.unbans}\``,
                    `📋 **Total: \`${serverTotal}\`** across \`${activeMods}\` moderator${activeMods !== 1 ? 's' : ''}`,
                ].join('  ·  '),
                inline: false,
            });

            // Leaderboard
            if (ranked.length === 0) {
                embed.addFields({
                    name: '🏆 Leaderboard',
                    value: '`No moderation actions found for the selected period.`',
                    inline: false,
                });
            } else {
                const topTotal = ranked[0][1].total;

                const lines = ranked.map(([modId, stats], i) => {
                    const user     = resolvedUsers[i];
                    const tag      = user ? user.tag : `Unknown (\`${modId}\`)`;
                    const rankIcon = RANK_EMOJI(i);
                    const prog     = bar(stats.total, topTotal, 10);
                    const lastAct  = stats.latest ? ts(stats.latest) : '—';

                    const breakdown = filterAction
                        ? ''
                        : ` *(🔨${stats.bans} 👢${stats.kicks} ⏱️${stats.timeouts} ⚠️${stats.warns})*`;

                    return `${rankIcon} **${tag}** — \`${stats.total}\` actions ${prog}${breakdown}\n   └ Last action: ${lastAct}`;
                });

                embed.addFields({
                    name: `🏆 Top ${ranked.length} Moderators`,
                    value: lines.join('\n'),
                    inline: false,
                });
            }

            embed
                .setFooter({ text: `Requested by ${interaction.user.tag} · ${periodLabel}${filterLabel}` })
                .setTimestamp();

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

            logger.info('Modstats command executed', {
                requesterId: interaction.user.id,
                guildId,
                period: periodStr,
                filterAction,
                totalCases: cases.length,
                activeMods,
            });

        } catch (error) {
            logger.error('Modstats command failed', {
                error: error.message,
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            try {
                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: 'Error',
                        description: 'Could not generate moderation statistics.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            } catch (replyError) {
                logger.error('Failed to send modstats error reply:', replyError);
            }
        }
    },
};
