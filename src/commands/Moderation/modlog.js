import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ChannelType,
} from 'discord.js';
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

const ACTION_LABEL = {
    'Member Banned':      'Banned',
    'Member Kicked':      'Kicked',
    'Member Timed Out':   'Timed out',
    'Member Unbanned':    'Unbanned',
    'Member Untimeouted': 'Untimeouted',
    'User Warned':        'Warned',
};

const ACTION_COLOR = {
    'Member Banned':      0xED4245,
    'Member Kicked':      0xFEE75C,
    'Member Timed Out':   0xFFA500,
    'Member Unbanned':    0x57F287,
    'Member Untimeouted': 0x57F287,
    'User Warned':        0xFFA500,
};

function ts(date) {
    const unix = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${unix}:R>`;
}

function fullTs(date) {
    const unix = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${unix}:f>`;
}

function truncate(str, max = 80) {
    if (!str) return '*No reason provided*';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

// Build a single action embed for the feed
function buildActionEmbed(c, targetUser, modUser, index, total) {
    const emoji  = ACTION_EMOJI[c.action]  ?? '📋';
    const label  = ACTION_LABEL[c.action]  ?? c.action;
    const color  = ACTION_COLOR[c.action]  ?? 0x5865F2;
    const target = targetUser ? `**${targetUser.tag}** (\`${targetUser.id}\`)` : (c.targetUserId ? `\`${c.targetUserId}\`` : '*Unknown*');
    const mod    = modUser    ? `**${modUser.tag}**`    : (c.moderatorId    ? `\`${c.moderatorId}\``    : '*Unknown*');
    const when   = c.createdAt ? `${ts(c.createdAt)} — ${fullTs(c.createdAt)}` : '—';
    const caseId = c.caseId ? ` · Case \`#${c.caseId}\`` : '';

    return createEmbed({ title: null, description: null })
        .setColor(color)
        .setAuthor({ name: `${emoji} ${label}${caseId}  [${index}/${total}]` })
        .addFields(
            { name: '🎯 Target',    value: target,              inline: true },
            { name: '🛡️ Moderator', value: mod,                 inline: true },
            { name: '📅 When',      value: when,                inline: false },
            { name: '📝 Reason',    value: truncate(c.reason),  inline: false },
        )
        .setFooter({ text: `Action ${index} of ${total}` });
}

export default {
    data: new SlashCommandBuilder()
        .setName('modlog')
        .setDescription('Post a formatted digest of recent moderation actions to a channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ViewAuditLog)
        .setDMPermission(false)
        .addChannelOption(option =>
            option
                .setName('channel')
                .setDescription('Channel to post the digest in (defaults to current channel)')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                .setRequired(false)
        )
        .addIntegerOption(option =>
            option
                .setName('limit')
                .setDescription('Number of recent actions to include (default 10, max 20)')
                .setMinValue(1)
                .setMaxValue(20)
                .setRequired(false)
        )
        .addStringOption(option =>
            option
                .setName('filter')
                .setDescription('Only include a specific action type')
                .setRequired(false)
                .addChoices(
                    { name: '🔨 Bans',       value: 'Member Banned' },
                    { name: '👢 Kicks',      value: 'Member Kicked' },
                    { name: '⏱️ Timeouts',   value: 'Member Timed Out' },
                    { name: '⚠️ Warnings',   value: 'User Warned' },
                    { name: '🔓 Unbans',     value: 'Member Unbanned' },
                    { name: '✅ Untimeouts', value: 'Member Untimeouted' },
                )
        )
        .addStringOption(option =>
            option
                .setName('style')
                .setDescription('How to display the digest (default: timeline)')
                .setRequired(false)
                .addChoices(
                    { name: '📋 Timeline  — one embed per action',       value: 'timeline' },
                    { name: '📊 Summary   — single compact embed',       value: 'summary' },
                )
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) {
            logger.warn('Modlog defer failed', { userId: interaction.user.id });
            return;
        }

        try {
            const targetChannel = interaction.options.getChannel('channel') ?? interaction.channel;
            const limit         = interaction.options.getInteger('limit')  ?? 10;
            const filterAction  = interaction.options.getString('filter')  ?? null;
            const style         = interaction.options.getString('style')   ?? 'timeline';
            const guildId       = interaction.guild.id;

            // ── Permission check on target channel ───────────────────────
            const botMember = interaction.guild.members.me;
            const perms     = targetChannel.permissionsFor(botMember);
            if (!perms?.has(['SendMessages', 'EmbedLinks'])) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '❌ Missing Permissions',
                        description: `I don't have **Send Messages** and **Embed Links** permission in ${targetChannel}.`,
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // ── Fetch cases ───────────────────────────────────────────────
            const fetchFilters = { limit };
            if (filterAction) fetchFilters.action = filterAction;
            const cases = await getModerationCases(guildId, fetchFilters);

            if (cases.length === 0) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '📋 No Actions Found',
                        description: filterAction
                            ? `No **${ACTION_LABEL[filterAction] ?? filterAction}** actions found in this server.`
                            : 'No moderation actions found for this server.',
                        color: 'warning',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // ── Resolve users in parallel ─────────────────────────────────
            const [targetUsers, modUsers] = await Promise.all([
                Promise.all(cases.map(c =>
                    c.targetUserId ? client.users.fetch(c.targetUserId).catch(() => null) : Promise.resolve(null)
                )),
                Promise.all(cases.map(c =>
                    c.moderatorId  ? client.users.fetch(c.moderatorId).catch(() => null)  : Promise.resolve(null)
                )),
            ]);

            // ── Post header ───────────────────────────────────────────────
            const filterLabel = filterAction ? ` · ${ACTION_EMOJI[filterAction] ?? ''} ${ACTION_LABEL[filterAction] ?? filterAction}s only` : '';
            const headerEmbed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({
                    name: `🛡️ Moderation Digest — ${interaction.guild.name}`,
                    iconURL: interaction.guild.iconURL({ size: 64 }) ?? undefined,
                })
                .setDescription(
                    `**${cases.length}** most recent action${cases.length !== 1 ? 's' : ''}${filterLabel}\n` +
                    `Posted by ${interaction.user} · <t:${Math.floor(Date.now() / 1000)}:F>`
                )
                .setThumbnail(interaction.guild.iconURL({ size: 128 }) ?? null);

            if (style === 'summary') {
                // ── Summary style: everything in one embed ────────────────
                const lines = cases.map((c, i) => {
                    const emoji  = ACTION_EMOJI[c.action] ?? '📋';
                    const label  = ACTION_LABEL[c.action] ?? c.action;
                    const target = targetUsers[i] ? targetUsers[i].tag : (c.targetUserId ?? '*Unknown*');
                    const mod    = modUsers[i]    ? modUsers[i].tag    : (c.moderatorId    ?? '*Unknown*');
                    const when   = c.createdAt ? ts(c.createdAt) : '—';
                    const reason = truncate(c.reason, 50);
                    const caseNum = c.caseId ? ` \`#${c.caseId}\`` : '';
                    return `${emoji}${caseNum} **${label}** · \`${target}\` by \`${mod}\` ${when}\n   └ ${reason}`;
                });

                // Discord field limit: 1024 chars. Split into chunks if needed.
                const CHUNK = 8;
                const chunks = [];
                for (let i = 0; i < lines.length; i += CHUNK) {
                    chunks.push(lines.slice(i, i + CHUNK).join('\n'));
                }

                chunks.forEach((chunk, i) => {
                    headerEmbed.addFields({
                        name: chunks.length > 1 ? `Actions (${i * CHUNK + 1}–${Math.min((i + 1) * CHUNK, lines.length)})` : 'Actions',
                        value: chunk,
                        inline: false,
                    });
                });

                headerEmbed.setFooter({ text: `${cases.length} action${cases.length !== 1 ? 's' : ''} · Requested by ${interaction.user.tag}` }).setTimestamp();

                await targetChannel.send({ embeds: [headerEmbed] });

            } else {
                // ── Timeline style: header + one embed per action ─────────
                await targetChannel.send({ embeds: [headerEmbed] });

                // Send in batches of 10 embeds (Discord message limit)
                const BATCH = 10;
                for (let i = 0; i < cases.length; i += BATCH) {
                    const batchEmbeds = cases
                        .slice(i, i + BATCH)
                        .map((c, j) => buildActionEmbed(c, targetUsers[i + j], modUsers[i + j], i + j + 1, cases.length));
                    await targetChannel.send({ embeds: batchEmbeds });
                }
            }

            // ── Confirm to invoker ────────────────────────────────────────
            const isSameChannel = targetChannel.id === interaction.channelId;
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: '✅ Digest Posted',
                    description: isSameChannel
                        ? `Moderation digest posted above — **${cases.length}** action${cases.length !== 1 ? 's' : ''}${filterLabel}.`
                        : `Moderation digest posted in ${targetChannel} — **${cases.length}** action${cases.length !== 1 ? 's' : ''}${filterLabel}.`,
                    color: 'success',
                })],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('Modlog command executed', {
                requesterId: interaction.user.id,
                targetChannelId: targetChannel.id,
                guildId,
                style,
                filterAction,
                caseCount: cases.length,
            });

        } catch (error) {
            logger.error('Modlog command failed', {
                error: error.message,
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            try {
                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: 'Error',
                        description: 'Could not post the moderation digest.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            } catch (replyError) {
                logger.error('Failed to send modlog error reply:', replyError);
            }
        }
    },
};
