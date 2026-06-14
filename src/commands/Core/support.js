import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('support')
        .setDescription('Get help, report issues, and find support resources'),

    async execute(interaction) {
        try {
            const embed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({
                    name: '🚑 Support & Help',
                    iconURL: interaction.client.user.displayAvatarURL({ size: 64 }),
                })
                .setDescription('Here are some quick resources to help you:')
                .addFields(
                    {
                        name: '📋 Browse Commands',
                        value: 'Use `/help` to see all available commands and what they do.',
                        inline: false,
                    },
                    {
                        name: '🚨 Report a Rule Violation',
                        value: 'Use `/report` to privately report a user or message to the moderation team.',
                        inline: false,
                    },
                    {
                        name: '📝 Appeal a Punishment',
                        value: 'If you believe a ban or timeout was issued unfairly, use `/appeal` to submit a formal appeal.',
                        inline: false,
                    },
                    {
                        name: '🛡️ Contact a Moderator',
                        value: 'Reach out to a server moderator or admin directly if your issue is urgent.',
                        inline: false,
                    },
                )
                .setFooter({ text: 'Ehab Bot — here to help keep the server running smoothly.' })
                .setTimestamp();

            await InteractionHelper.safeReply(interaction, { embeds: [embed], flags: MessageFlags.Ephemeral });

        } catch (error) {
            logger.error('Support command error:', error);
            await InteractionHelper.safeReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not display support information.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
