import { SlashCommandBuilder, version as djsVersion, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

function formatUptime(ms) {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    if (d > 0)  return `${d}d ${h % 24}h ${m % 60}m`;
    if (h > 0)  return `${h}h ${m % 60}m ${s % 60}s`;
    if (m > 0)  return `${m}m ${s % 60}s`;
    return `${s}s`;
}

export default {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('View live bot statistics and system information'),

    async execute(interaction) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) return;

        try {
            const client       = interaction.client;
            const totalGuilds  = client.guilds.cache.size;
            const totalMembers = client.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0);
            const totalCmds    = client.commands?.size ?? 0;
            const memMB        = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2);
            const uptime       = formatUptime(client.uptime ?? 0);
            const wsLatency    = Math.round(client.ws.ping);
            const shardCount   = client.shard?.count ?? 1;
            const nodeVersion  = process.version;

            const embed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({ name: '📊 Bot Statistics', iconURL: client.user.displayAvatarURL({ size: 64 }) })
                .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
                .addFields(
                    { name: '🏠 Servers',       value: `\`${totalGuilds.toLocaleString()}\``,  inline: true },
                    { name: '👥 Members',        value: `\`${totalMembers.toLocaleString()}\``, inline: true },
                    { name: '⚡ Commands',        value: `\`${totalCmds}\``,                    inline: true },
                    { name: '📡 WS Latency',     value: `\`${wsLatency}ms\``,                  inline: true },
                    { name: '🧠 Memory',         value: `\`${memMB} MB\``,                      inline: true },
                    { name: '🔀 Shards',         value: `\`${shardCount}\``,                   inline: true },
                    { name: '⏱️ Uptime',         value: `\`${uptime}\``,                        inline: true },
                    { name: '🟩 Node.js',        value: `\`${nodeVersion}\``,                   inline: true },
                    { name: '🔷 Discord.js',     value: `\`v${djsVersion}\``,                   inline: true },
                )
                .setTimestamp()
                .setFooter({ text: `${client.user.username} • Running since startup` });

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

        } catch (error) {
            logger.error('Stats command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not fetch bot statistics.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
