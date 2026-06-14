import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { addTempBan, getTempBan, removeTempBan } from '../../services/tempbanService.js';

// Parse duration strings like "1h", "30m", "7d", "2h30m"
function parseDuration(input) {
    const str = input.trim().toLowerCase();
    const re  = /(\d+)\s*([smhd])/g;
    let total = 0, match;
    while ((match = re.exec(str)) !== null) {
        const n = parseInt(match[1], 10);
        switch (match[2]) {
            case 's': total += n;            break;
            case 'm': total += n * 60;       break;
            case 'h': total += n * 3600;     break;
            case 'd': total += n * 86400;    break;
        }
    }
    return total; // seconds
}

function formatDuration(secs) {
    const d = Math.floor(secs / 86400);
    const h = Math.floor((secs % 86400) / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const parts = [];
    if (d) parts.push(`${d}d`);
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    if (s) parts.push(`${s}s`);
    return parts.join(' ') || '0s';
}

export default {
    data: new SlashCommandBuilder()
        .setName('tempban')
        .setDescription('Temporarily ban a member — they are automatically unbanned when the time expires')
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
        .setDMPermission(false)
        .addUserOption(opt =>
            opt.setName('target')
                .setDescription('Member to temporarily ban')
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName('duration')
                .setDescription('Ban duration e.g. 1h, 30m, 7d, 2h30m (max 365d)')
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName('reason')
                .setDescription('Reason for the temporary ban')
                .setRequired(false)
        )
        .addIntegerOption(opt =>
            opt.setName('delete_days')
                .setDescription('Days of messages to delete (0–7, default 0)')
                .setMinValue(0)
                .setMaxValue(7)
                .setRequired(false)
        ),

    async execute(interaction, _config, _client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const user       = interaction.options.getUser('target');
            const durationStr = interaction.options.getString('duration');
            const reason     = interaction.options.getString('reason') ?? 'No reason provided';
            const deleteDays = interaction.options.getInteger('delete_days') ?? 0;
            const guild      = interaction.guild;

            // Parse duration
            const seconds = parseDuration(durationStr);
            if (seconds <= 0) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '❌ Invalid Duration',
                        description: 'Could not parse the duration. Use formats like `1h`, `30m`, `7d`, `2h30m`.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const MAX_SECS = 365 * 86400;
            if (seconds > MAX_SECS) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Duration Too Long', description: 'Maximum tempban duration is **365 days**.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Fetch member for hierarchy check
            const member = guild.members.cache.get(user.id)
                ?? await guild.members.fetch(user.id).catch(() => null);

            if (member) {
                const executor = guild.members.cache.get(interaction.user.id);
                if (member.roles.highest.position >= executor.roles.highest.position && interaction.user.id !== guild.ownerId) {
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({ title: '❌ Hierarchy Error', description: 'You cannot ban someone with an equal or higher role.', color: 'error' })],
                        flags: MessageFlags.Ephemeral,
                    });
                }
                if (member.roles.highest.position >= guild.members.me.roles.highest.position) {
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({ title: '❌ Bot Hierarchy Error', description: 'I cannot ban someone with a higher or equal role to mine.', color: 'error' })],
                        flags: MessageFlags.Ephemeral,
                    });
                }
            }

            // Check if already temp-banned
            const existing = await getTempBan(guild.id, user.id);
            if (existing) {
                const expiresTs = Math.floor(new Date(existing.expiresAt).getTime() / 1000);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '⚠️ Already Temp-Banned',
                        description: `**${user.tag}** is already temp-banned in this server. Their ban expires <t:${expiresTs}:R>.\n\nUse \`/unban\` first if you want to reissue the ban with a new duration.`,
                        color: 'warning',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const expiresAt = new Date(Date.now() + seconds * 1000).toISOString();
            const expiresTs = Math.floor(Date.now() / 1000 + seconds);

            // DM the user before banning
            await user.send({
                embeds: [createEmbed({
                    title: `🔨 You have been temporarily banned from ${guild.name}`,
                    description: `**Duration:** ${formatDuration(seconds)}\n**Expires:** <t:${expiresTs}:F>\n**Reason:** ${reason}`,
                    color: 'error',
                })],
            }).catch(() => null);

            // Execute the ban
            await guild.bans.create(user.id, {
                reason: `[TEMPBAN ${formatDuration(seconds)}] ${interaction.user.tag}: ${reason}`,
                deleteMessageDays: deleteDays,
            });

            // Store in DB for auto-unban
            await addTempBan({
                guildId:     guild.id,
                userId:      user.id,
                moderatorId: interaction.user.id,
                reason,
                expiresAt,
            });

            logger.info('Tempban issued', {
                guildId: guild.id,
                targetId: user.id,
                duration: seconds,
                expiresAt,
                moderatorId: interaction.user.id,
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: '🔨 Temporary Ban Issued',
                    description: `**${user.tag}** has been temporarily banned.`,
                    color: 'error',
                }).addFields(
                    { name: '👤 User',        value: `${user} (\`${user.id}\`)`,   inline: true },
                    { name: '⏱️ Duration',    value: formatDuration(seconds),        inline: true },
                    { name: '🔓 Expires',     value: `<t:${expiresTs}:F>`,           inline: false },
                    { name: '📝 Reason',      value: reason,                         inline: false },
                    { name: '🛡️ Banned by',  value: `${interaction.user}`,          inline: true },
                )],
                flags: MessageFlags.Ephemeral,
            });

        } catch (error) {
            logger.error('Tempban command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: `Could not issue the temporary ban: ${error.message}`, color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
