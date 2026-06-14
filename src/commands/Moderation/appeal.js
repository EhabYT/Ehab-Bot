import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getFromDb, setInDb } from '../../utils/database.js';

export function appealChannelKey(guildId)  { return `appeal_channel:${guildId}`; }
export function appealDataKey(guildId, userId, appealId) {
    return `appeal:${guildId}:${userId}:${appealId}`;
}
export function appealPendingKey(guildId, userId) {
    return `appeal:pending:${guildId}:${userId}`;
}

export function buildAppealEmbed(user, guildName, reason, appealId, status = 'pending') {
    const statusMap = {
        pending:  { label: '⏳ Pending Review', color: 0xFFA500 },
        approved: { label: '✅ Approved',        color: 0x57F287 },
        denied:   { label: '❌ Denied',           color: 0xED4245 },
    };
    const { label, color } = statusMap[status] ?? statusMap.pending;

    return createEmbed({ title: null, description: null })
        .setColor(color)
        .setAuthor({
            name: `📋 Ban Appeal — ${user.tag}`,
            iconURL: user.displayAvatarURL({ size: 64 }),
        })
        .setThumbnail(user.displayAvatarURL({ size: 128, dynamic: true }))
        .addFields(
            { name: '👤 User',        value: `${user} (\`${user.id}\`)`, inline: true },
            { name: '📛 Username',     value: `\`${user.tag}\``,          inline: true },
            { name: '🔖 Appeal ID',   value: `\`${appealId}\``,           inline: true },
            { name: '📝 Reason',       value: reason.length > 1000 ? reason.slice(0, 997) + '…' : reason, inline: false },
            { name: '📊 Status',       value: label,                       inline: true },
            { name: '🕒 Submitted',    value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
        )
        .setFooter({ text: `Server: ${guildName} · Use the buttons below to action this appeal` })
        .setTimestamp();
}

export function buildActionRow(guildId, userId, appealId, disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`appeal_approve:${guildId}:${userId}:${appealId}`)
            .setLabel('✅ Approve & Unban')
            .setStyle(ButtonStyle.Success)
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId(`appeal_deny:${guildId}:${userId}:${appealId}`)
            .setLabel('❌ Deny')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(disabled),
    );
}

export default {
    data: new SlashCommandBuilder()
        .setName('appeal')
        .setDescription('Ban appeal system')
        .setDMPermission(true)
        .addSubcommand(sub =>
            sub
                .setName('submit')
                .setDescription('Submit a ban appeal (use in DMs if you are banned)')
                .addStringOption(opt =>
                    opt
                        .setName('server_id')
                        .setDescription('The ID of the server you were banned from')
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub
                .setName('setup')
                .setDescription('Set the channel where ban appeals are posted (admin only)')
                .addChannelOption(opt =>
                    opt
                        .setName('channel')
                        .setDescription('Channel to receive ban appeals')
                        .setRequired(true)
                )
        ),

    async execute(interaction, _config, client) {
        const sub = interaction.options.getSubcommand();

        // ── SETUP ──────────────────────────────────────────────────────────
        if (sub === 'setup') {
            if (!interaction.guild) {
                return interaction.reply({
                    content: 'This subcommand must be used inside a server.',
                    flags: MessageFlags.Ephemeral,
                });
            }

            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return interaction.reply({
                    embeds: [createEmbed({
                        title: '❌ Missing Permission',
                        description: 'You need **Manage Server** permission to configure the appeal channel.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const channel = interaction.options.getChannel('channel');
            const perms   = channel.permissionsFor(interaction.guild.members.me);

            if (!perms?.has(['SendMessages', 'EmbedLinks'])) {
                return interaction.reply({
                    embeds: [createEmbed({
                        title: '❌ Missing Bot Permissions',
                        description: `I need **Send Messages** and **Embed Links** in ${channel} to post appeals there.`,
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            await setInDb(appealChannelKey(interaction.guild.id), channel.id);

            logger.info('Appeal channel set', { guildId: interaction.guild.id, channelId: channel.id, userId: interaction.user.id });

            return interaction.reply({
                embeds: [createEmbed({
                    title: '✅ Appeal Channel Set',
                    description: `Ban appeals will now be posted in ${channel}.\n\nBanned users can submit an appeal by DMing me and running:\n\`/appeal submit server_id:${interaction.guild.id}\``,
                    color: 'success',
                })],
                flags: MessageFlags.Ephemeral,
            });
        }

        // ── SUBMIT ─────────────────────────────────────────────────────────
        if (sub === 'submit') {
            const guildId = interaction.options.getString('server_id').trim();

            // Validate guild ID looks like a snowflake
            if (!/^\d{17,20}$/.test(guildId)) {
                return interaction.reply({
                    embeds: [createEmbed({
                        title: '❌ Invalid Server ID',
                        description: 'Please provide a valid server ID (a long number). You can get it by right-clicking the server name with Developer Mode on.',
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Check the bot is in that guild
            const guild = client.guilds.cache.get(guildId);
            if (!guild) {
                return interaction.reply({
                    embeds: [createEmbed({
                        title: '❌ Server Not Found',
                        description: "I'm not in that server, or the ID is incorrect. Please double-check the server ID.",
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Check appeal channel is configured
            const appealChannelId = await getFromDb(appealChannelKey(guildId), null);
            if (!appealChannelId) {
                return interaction.reply({
                    embeds: [createEmbed({
                        title: '❌ Appeals Not Set Up',
                        description: `**${guild.name}** has not configured a ban appeal channel yet. Please contact the server staff directly.`,
                        color: 'error',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Check for existing pending appeal
            const hasPending = await getFromDb(appealPendingKey(guildId, interaction.user.id), false);
            if (hasPending) {
                return interaction.reply({
                    embeds: [createEmbed({
                        title: '⏳ Appeal Already Pending',
                        description: `You already have a pending ban appeal in **${guild.name}**. Please wait for staff to review it before submitting another.`,
                        color: 'warning',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Show the modal
            const modal = new ModalBuilder()
                .setCustomId(`appeal_submit:${guildId}`)
                .setTitle(`Ban Appeal — ${guild.name}`.slice(0, 45));

            const reasonInput = new TextInputBuilder()
                .setCustomId('appeal_reason')
                .setLabel('Why should your ban be lifted?')
                .setStyle(TextInputStyle.Paragraph)
                .setPlaceholder('Explain what happened, why you were banned, and why you think it should be lifted. Be honest and respectful.')
                .setMinLength(30)
                .setMaxLength(1000)
                .setRequired(true);

            modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
            await interaction.showModal(modal);

            logger.info('Appeal modal shown', { userId: interaction.user.id, guildId });
        }
    },
};
