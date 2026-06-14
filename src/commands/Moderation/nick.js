import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('nick')
        .setDescription('Change or clear a member\'s nickname')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
        .setDMPermission(false)
        .addUserOption(opt =>
            opt.setName('target')
                .setDescription('Member whose nickname to change')
                .setRequired(true)
        )
        .addStringOption(opt =>
            opt.setName('nickname')
                .setDescription('New nickname (leave blank to clear their nickname)')
                .setMaxLength(32)
                .setRequired(false)
        )
        .addStringOption(opt =>
            opt.setName('reason')
                .setDescription('Reason (logged)')
                .setRequired(false)
        ),

    async execute(interaction, _config, _client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const user     = interaction.options.getUser('target');
            const newNick  = interaction.options.getString('nickname') ?? null;
            const reason   = interaction.options.getString('reason') ?? 'No reason provided';
            const guild    = interaction.guild;

            const member = guild.members.cache.get(user.id)
                ?? await guild.members.fetch(user.id).catch(() => null);

            if (!member) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Member Not Found', description: 'That user is not in this server.', color: 'error' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Role hierarchy check
            const executor = guild.members.cache.get(interaction.user.id);
            if (member.roles.highest.position >= executor.roles.highest.position && interaction.user.id !== guild.ownerId) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '❌ Hierarchy Error',
                        description: 'You cannot change the nickname of someone with an equal or higher role than you.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Bot hierarchy check
            const botMember = guild.members.me;
            if (member.roles.highest.position >= botMember.roles.highest.position && member.id !== guild.ownerId) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '❌ Bot Hierarchy Error',
                        description: "I can't change the nickname of someone with a higher or equal role to mine.",
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const previousNick = member.nickname ?? member.user.username;
            await member.setNickname(newNick, `${interaction.user.tag}: ${reason}`);

            const isCleared = newNick === null;
            const displayNew = isCleared ? `*(reset to* \`${member.user.username}\`*)* ` : `\`${newNick}\``;

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: isCleared ? '🔄 Nickname Cleared' : '✏️ Nickname Changed',
                    description: isCleared
                        ? `Nickname for ${member} has been reset to their username.`
                        : `Nickname for ${member} has been updated.`,
                    color: 'success',
                }).addFields(
                    { name: '👤 Member',      value: `${member} (\`${user.tag}\`)`, inline: true },
                    { name: '⏪ Previous',    value: `\`${previousNick}\``,          inline: true },
                    { name: '⏩ New',         value: displayNew,                    inline: true },
                    { name: '📝 Reason',      value: reason,                        inline: false },
                    { name: '🛡️ Changed by', value: `${interaction.user}`,         inline: true },
                )],
                flags: MessageFlags.Ephemeral,
            });

            logger.info('Nickname changed', {
                guildId: guild.id,
                targetId: user.id,
                previous: previousNick,
                newNick,
                moderatorId: interaction.user.id,
            });

        } catch (error) {
            logger.error('Nick command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not change the nickname.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
