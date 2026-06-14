import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

function latencyBar(ms) {
    if (ms < 100)  return `🟢 \`${ms}ms\` — Excellent`;
    if (ms < 200)  return `🟡 \`${ms}ms\` — Good`;
    if (ms < 400)  return `🟠 \`${ms}ms\` — Fair`;
    return              `🔴 \`${ms}ms\` — Poor`;
}

export default {
    data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription("Check the bot's response latency and WebSocket connection"),

    async execute(interaction) {
        // Capture the sent timestamp before defer so we get accurate round-trip
        const sentAt = Date.now();

        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) return;

        try {
            const botLatency = Date.now() - sentAt;
            const wsLatency  = Math.round(interaction.client.ws.ping);

            const embed = createEmbed({ title: null, description: null })
                .setColor(botLatency < 200 ? 0x57F287 : botLatency < 400 ? 0xFEE75C : 0xED4245)
                .setAuthor({ name: '🏓 Pong!' })
                .addFields(
                    { name: '📡 Round-trip Latency', value: latencyBar(botLatency), inline: false },
                    { name: '🔗 WebSocket Heartbeat', value: latencyBar(wsLatency), inline: false },
                )
                .setTimestamp();

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

        } catch (error) {
            logger.error('Ping command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not determine latency.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
