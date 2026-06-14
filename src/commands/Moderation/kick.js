import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('kick')
        .setDescription('Kick a member from the server')
        .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
        .setDMPermission(false)
        .addUserOption(o =>
            o.setName('target').setDescription('The member to kick').setRequired(true)
        )
        .addStringOption(o =>
            o.setName('reason').setDescription('Reason for the kick').setRequired(false).setMaxLength(500)
        )
        .addBooleanOption(o =>
            o.setName('silent').setDescription('Skip DMing the user before kicking (default: false)').setRequired(false)
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const targetUser = interaction.options.getUser('target');
            const member     = interaction.options.getMember('target');
            const reason     = interaction.options.getString('reason') ?? 'No reason provided';
            const silent     = interaction.options.getBoolean('silent') ?? false;
            const guild      = interaction.guild;

            if (targetUser.id === interaction.user.id) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Target', description: 'You cannot kick yourself.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (targetUser.id === client.user.id) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Invalid Target', description: 'You cannot kick the bot.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (!member) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Not in Server', description: 'That user is not currently in this server.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Hierarchy checks
            const executor = guild.members.cache.get(interaction.user.id);
            if (executor.roles.highest.position <= member.roles.highest.position && interaction.user.id !== guild.ownerId) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Hierarchy Error', description: 'You cannot kick someone with an equal or higher role than you.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }
            if (!member.kickable) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Bot Hierarchy Error', description: "I can't kick this user — their role is equal or higher than mine.", color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // DM before kicking (they lose server access after)
            if (!silent) {
                await targetUser.send({
                    embeds: [createEmbed({ title: null, description: null })
                        .setColor(0xFEE75C)
                        .setAuthor({
                            name: `👢 You have been kicked from ${guild.name}`,
                            iconURL: guild.iconURL({ size: 64 }) ?? undefined,
                        })
                        .addFields(
                            { name: '📝 Reason',    value: reason,                 inline: false },
                            { name: '🛡️ Kicked by', value: interaction.user.tag,  inline: true  },
                        )
                        .setFooter({ text: 'You may rejoin the server if you have an invite.' })
                        .setTimestamp()
                    ],
                }).catch(() => null);
            }

            await member.kick(reason);

            const caseId = await logModerationAction({
                client,
                guild,
                event: {
                    action: 'Member Kicked',
                    target: `${targetUser.tag} (${targetUser.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason,
                    metadata: { userId: targetUser.id, moderatorId: interaction.user.id },
                },
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: null, description: null })
                    .setColor(0xFEE75C)
                    .setAuthor({ name: '👢 Member Kicked', iconURL: targetUser.displayAvatarURL({ size: 64 }) })
                    .setThumbnail(targetUser.displayAvatarURL({ size: 128, dynamic: true }))
                    .addFields(
                        { name: '👤 User',       value: `${targetUser} (\`${targetUser.tag}\`)`, inline: true  },
                        { name: '🔖 Case ID',    value: `\`#${caseId}\``,                         inline: true  },
                        { name: '📝 Reason',     value: reason,                                    inline: false },
                        { name: '🛡️ Kicked by', value: `${interaction.user}`,                     inline: true  },
                        { name: '💬 DM Sent',    value: silent ? 'No *(silent)*' : '✅ Yes',      inline: true  },
                    )
                    .setTimestamp()
                ],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('Kick executed', { guildId: guild.id, targetId: targetUser.id, moderatorId: interaction.user.id, caseId });

        } catch (error) {
            logger.error('Kick command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Kick Failed', description: error.message ?? 'Could not kick the user.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
