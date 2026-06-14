import { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('avatar')
        .setDescription("Display a user's avatar — shows both their global and server-specific avatar")
        .addUserOption(o =>
            o.setName('target').setDescription('User to look up (defaults to yourself)').setRequired(false)
        ),

    async execute(interaction) {
        try {
            const user   = interaction.options.getUser('target') ?? interaction.user;
            const member = interaction.guild?.members.cache.get(user.id)
                           ?? await interaction.guild?.members.fetch(user.id).catch(() => null);

            // Global avatar (always available)
            const globalUrl  = user.displayAvatarURL({ size: 2048, dynamic: true, extension: 'png' });
            // Server-specific avatar (may be null if no guild avatar set)
            const serverUrl  = member?.avatarURL({ size: 2048, dynamic: true, extension: 'png' }) ?? null;

            const hasServerAvatar = !!serverUrl && serverUrl !== globalUrl;

            const embed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({ name: `${user.tag}'s Avatar`, iconURL: user.displayAvatarURL({ size: 64 }) })
                .setImage(hasServerAvatar ? serverUrl : globalUrl)
                .setTimestamp();

            if (hasServerAvatar) {
                embed.setDescription(`Showing **server avatar**.\n[Global Avatar](${globalUrl}) · [Server Avatar](${serverUrl})`);
            } else {
                embed.setDescription(`[PNG](${globalUrl}) · [WebP](${user.displayAvatarURL({ size: 2048, dynamic: true, extension: 'webp' })})`);
            }

            // Quick-access download buttons
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setLabel('Global Avatar')
                    .setStyle(ButtonStyle.Link)
                    .setURL(globalUrl),
                ...(hasServerAvatar
                    ? [new ButtonBuilder()
                        .setLabel('Server Avatar')
                        .setStyle(ButtonStyle.Link)
                        .setURL(serverUrl)]
                    : []
                ),
            );

            await InteractionHelper.safeReply(interaction, {
                embeds: [embed],
                components: [row],
            });

            logger.info('Avatar command executed', { userId: interaction.user.id, targetUserId: user.id, guildId: interaction.guildId });

        } catch (error) {
            logger.error('Avatar command error:', error);
            await InteractionHelper.safeReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not retrieve the avatar.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
