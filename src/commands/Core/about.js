import { SlashCommandBuilder, version, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('about')
        .setDescription('Learn about Ehab Bot and its creator'),

    async execute(interaction) {
        try {
            await InteractionHelper.safeDefer(interaction);

            const client = interaction.client;
            const totalGuilds = client.guilds.cache.size;
            const totalMembers = client.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0);
            const uptimeSeconds = Math.floor(process.uptime());
            const hours = Math.floor(uptimeSeconds / 3600);
            const minutes = Math.floor((uptimeSeconds % 3600) / 60);
            const seconds = uptimeSeconds % 60;
            const uptimeString = `${hours}h ${minutes}m ${seconds}s`;

            const embed = createEmbed({
                title: '✨ About Ehab Bot',
                description:
                    'A powerful, modular Discord bot built to enhance your community experience.\n' +
                    'Packed with moderation, economy, leveling, giveaways, tickets, and much more.',
            })
                .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
                .addFields(
                    {
                        name: '👤 Owner',
                        value: 'Ehab',
                        inline: true,
                    },
                    {
                        name: '🤖 Bot Tag',
                        value: client.user.tag,
                        inline: true,
                    },
                    {
                        name: '⚙️ Version',
                        value: 'v1.1.1',
                        inline: true,
                    },
                    {
                        name: '🏠 Servers',
                        value: `${totalGuilds}`,
                        inline: true,
                    },
                    {
                        name: '👥 Users',
                        value: `${totalMembers.toLocaleString()}`,
                        inline: true,
                    },
                    {
                        name: '⏱️ Uptime',
                        value: uptimeString,
                        inline: true,
                    },
                    {
                        name: '📦 Discord.js',
                        value: `v${version}`,
                        inline: true,
                    },
                    {
                        name: '🟢 Node.js',
                        value: process.version,
                        inline: true,
                    },
                    {
                        name: '🗃️ Database',
                        value: 'PostgreSQL',
                        inline: true,
                    },
                    {
                        name: '🛠️ Features',
                        value:
                            '`Moderation` `Economy` `Leveling`\n' +
                            '`Tickets` `Giveaways` `Birthdays`\n' +
                            '`Welcome` `Reaction Roles` `Voice`',
                        inline: false,
                    },
                )
                .setFooter({ text: 'Made with ❤️ by Ehab' })
                .setTimestamp();

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
        } catch (error) {
            logger.error('About command error:', error);
            try {
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: 'System Error', description: 'Could not load bot info.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            } catch (replyError) {
                logger.error('Failed to send error reply:', replyError);
            }
        }
    },
};
