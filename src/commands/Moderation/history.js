import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getModerationCases } from '../../utils/moderation.js';

const ACTION_EMOJI = {
    'Member Banned':      '🔨',
    'Member Kicked':      '👢',
    'Member Timed Out':   '⏱️',
    'Member Unbanned':    '🔓',
    'Member Untimeouted': '✅',
    'User Warned':        '⚠️',
};

const ACTION_SHORT = {
    'Member Banned':      'Ban',
    'Member Kicked':      'Kick',
    'Member Timed Out':   'Timeout',
    'Member Unbanned':    'Unban',
    'Member Untimeouted': 'Untimeout',
    'User Warned':        'Warn',
};

const PAGE_SIZE = 10;

function ts(date) {
    const unix = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${unix}:R>`;
}

function truncate(str, max = 55) {
    if (!str) return '*No reason provided*';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

export default {
    data: new SlashCommandBuilder()
        .setName('history')
        .setDescription('View a moderator\'s action history for this server')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addUserOption(option =>
            option
                .setName('moderator')
                .setDescription('Moderator to look up (defaults to yourself)')
                .setRequired(false)
        )
        .addStringOption(option =>
            option
                .setName('filter')
                .setDescription('Only show a specific action type')
                .setRequired(false)
                .addChoices(
                    { name: '🔨 Bans',     value: 'Member Banned' },
                    { name: '👢 Kicks',    value: 'Member Kicked' },
                    { name: '⏱️ Timeouts', value: 'Member Timed Out' },
                    { name: '⚠️ Warnings', value: 'User Warned' },
                    { name: '🔓 Unbans',   value: 'Member Unbanned' },
                    { name: '✅ Untimeouts', value: 'Member Untimeouted' },
                )
        )
        .addIntegerOption(option =>
            option
                .setName('page')
                .setDescription('Page number (default: 1)')
                .setRequired(false)
                .setMinValue(1)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) {
            logger.warn('History defer failed', { userId: interaction.user.id });
            return;
        }

        try {
            const targetUser = interaction.options.getUser('moderator') ?? interaction.user;
            const filterAction = interaction.options.getString('filter') ?? null;
            const page = interaction.options.getInteger('page') ?? 1;

            const guildId = interaction.guild.id;
            const modId   = targetUser.id;

            // ── Fetch all cases for this moderator (up to 500) ──────────────
            const filters = { moderatorId: modId, limit: 500 };
            if (filterAction) filters.action = filterAction;

            const allCases = await getModerationCases(guildId, filters);

            // ── Totals (unfiltered for summary, re-fetch if filter applied) ──
            let totals = { bans: 0, kicks: 0, timeouts: 0, warns: 0, unbans: 0, untimeouts: 0 };
            if (filterAction) {
                const unfiltered = await getModerationCases(guildId, { moderatorId: modId, limit: 500 });
                for (const c of unfiltered) {
                    if (c.action === 'Member Banned')      totals.bans++;
                    else if (c.action === 'Member Kicked') totals.kicks++;
                    else if (c.action === 'Member Timed Out') totals.timeouts++;
                    else if (c.action === 'User Warned')   totals.warns++;
                    else if (c.action === 'Member Unbanned') totals.unbans++;
                    else if (c.action === 'Member Untimeouted') totals.untimeouts++;
                }
            } else {
                for (const c of allCases) {
                    if (c.action === 'Member Banned')      totals.bans++;
                    else if (c.action === 'Member Kicked') totals.kicks++;
                    else if (c.action === 'Member Timed Out') totals.timeouts++;
                    else if (c.action === 'User Warned')   totals.warns++;
                    else if (c.action === 'Member Unbanned') totals.unbans++;
                    else if (c.action === 'Member Untimeouted') totals.untimeouts++;
                }
            }

            const totalActions = allCases.length;
            const totalPages   = Math.max(1, Math.ceil(totalActions / PAGE_SIZE));
            const safePage     = Math.min(page, totalPages);
            const offset       = (safePage - 1) * PAGE_SIZE;
            const pageSlice    = allCases.slice(offset, offset + PAGE_SIZE);

            // ── Resolve target user display names in parallel ────────────────
            const targetUsers = await Promise.all(
                pageSlice.map(c =>
                    c.targetUserId
                        ? client.users.fetch(c.targetUserId).catch(() => null)
                        : Promise.resolve(null)
                )
            );

            // ── Build case lines ─────────────────────────────────────────────
            const caseLines = pageSlice.map((c, i) => {
                const emoji   = ACTION_EMOJI[c.action] ?? '📋';
                const short   = ACTION_SHORT[c.action] ?? c.action;
                const target  = targetUsers[i] ? `**${targetUsers[i].tag}**` : (c.targetUserId ? `\`${c.targetUserId}\`` : '*Unknown*');
                const reason  = truncate(c.reason);
                const when    = c.createdAt ? ts(c.createdAt) : '—';
                const caseNum = c.caseId ? ` \`#${c.caseId}\`` : '';
                return `${emoji}${caseNum} → ${target} — ${reason} ${when}`;
            });

            // ── Embed ────────────────────────────────────────────────────────
            const isSelf = targetUser.id === interaction.user.id;
            const totalStr = (totals.bans + totals.kicks + totals.timeouts + totals.warns + totals.unbans + totals.untimeouts);

            const embed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({
                    name: `📋 Mod History — ${targetUser.tag}${isSelf ? ' (you)' : ''}`,
                    iconURL: targetUser.displayAvatarURL({ size: 64 }),
                })
                .setThumbnail(targetUser.displayAvatarURL({ size: 128, dynamic: true }));

            // Summary strip
            embed.addFields({
                name: '📊 Action Summary',
                value: [
                    `🔨 Bans: \`${totals.bans}\``,
                    `👢 Kicks: \`${totals.kicks}\``,
                    `⏱️ Timeouts: \`${totals.timeouts}\``,
                    `⚠️ Warns: \`${totals.warns}\``,
                    `🔓 Unbans: \`${totals.unbans}\``,
                    `✅ Untimeouts: \`${totals.untimeouts}\``,
                    `📋 **Total: \`${totalStr}\`**`,
                ].join('  ·  '),
                inline: false,
            });

            // Filter notice
            if (filterAction) {
                embed.addFields({
                    name: '🔍 Filtered by',
                    value: `${ACTION_EMOJI[filterAction] ?? '📋'} ${ACTION_SHORT[filterAction] ?? filterAction} — showing ${totalActions} result${totalActions !== 1 ? 's' : ''}`,
                    inline: false,
                });
            }

            // Cases list
            if (pageSlice.length > 0) {
                embed.addFields({
                    name: `🗂️ Cases — Page ${safePage}/${totalPages}`,
                    value: caseLines.join('\n'),
                    inline: false,
                });
            } else {
                embed.addFields({
                    name: '🗂️ Cases',
                    value: filterAction
                        ? `\`No ${ACTION_SHORT[filterAction] ?? filterAction} cases found.\``
                        : '`No moderation actions on record for this moderator.`',
                    inline: false,
                });
            }

            // Pagination hint
            if (totalPages > 1) {
                embed.addFields({
                    name: '📄 Pagination',
                    value: safePage < totalPages
                        ? `Page **${safePage}** of **${totalPages}** — use \`/history moderator:@${targetUser.username} page:${safePage + 1}\` for next`
                        : `Page **${safePage}** of **${totalPages}** — you're on the last page`,
                    inline: false,
                });
            }

            embed
                .setFooter({ text: `Requested by ${interaction.user.tag} · User ID: ${modId}` })
                .setTimestamp();

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('History command executed', {
                requesterId: interaction.user.id,
                targetModId: modId,
                guildId,
                filterAction,
                page: safePage,
                totalActions,
            });

        } catch (error) {
            logger.error('History command failed', {
                error: error.message,
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            try {
                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: 'Error',
                        description: 'Could not fetch moderation history.',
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
