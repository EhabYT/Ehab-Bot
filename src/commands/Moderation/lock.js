import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logEvent } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('lock')
        .setDescription('Lock a channel — prevents @everyone from sending messages')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .setDMPermission(false)
        .addChannelOption(o =>
            o.setName('channel')
                .setDescription('Channel to lock (defaults to current channel)')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum)
                .setRequired(false)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for locking (shown in the channel)').setRequired(false).setMaxLength(300)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const channel       = interaction.options.getChannel('channel') ?? interaction.channel;
            const reason        = interaction.options.getString('reason') ?? 'No reason provided';
            const everyoneRole  = interaction.guild.roles.everyone;

            // Bot permission check
            const botPerms = channel.permissionsFor(interaction.guild.members.me);
            if (!botPerms?.has(PermissionFlagsBits.ManageChannels)) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Missing Permission', description: `I need **Manage Channel** permission in ${channel}.`, color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const currentPerms = channel.permissionsFor(everyoneRole);
            if (currentPerms.has(PermissionFlagsBits.SendMessages) === false) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '🔒 Already Locked', description: `${channel} is already locked.`, color: 'warning' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            await channel.permissionOverwrites.edit(
                everyoneRole,
                { SendMessages: false },
                { type: 0, reason: `${interaction.user.tag}: ${reason}` },
            );

            // Post a visible notice in the locked channel (unless it's the same channel)
            await channel.send({
                embeds: [createEmbed({ title: null, description: null })
                    .setColor(0xED4245)
                    .setAuthor({ name: '🔒 Channel Locked' })
                    .setDescription(`This channel has been locked by ${interaction.user}.\n**Reason:** ${reason}`)
                    .setTimestamp()
                ],
            }).catch(() => null);

            await logEvent({
                client,
                guild: interaction.guild,
                event: {
                    action: 'Channel Locked',
                    target: `${channel.name} (${channel.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason,
                    metadata: { channelId: channel.id, category: channel.parent?.name ?? 'None', moderatorId: interaction.user.id },
                },
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: null, description: null })
                    .setColor(0xED4245)
                    .setAuthor({ name: '🔒 Channel Locked' })
                    .addFields(
                        { name: '📍 Channel',   value: `${channel}`,          inline: true  },
                        { name: '📝 Reason',    value: reason,                 inline: false },
                        { name: '🛡️ Locked by', value: `${interaction.user}`, inline: true  },
                    )
                    .setTimestamp()
                ],
                flags: MessageFlags.Ephemeral,
            });

        } catch (error) {
            logger.error('Lock command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Lock Failed', description: 'Could not lock the channel. Check my Manage Channel permission.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
