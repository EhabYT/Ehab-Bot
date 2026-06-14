import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('find')
        .setDescription('Search server members by username, nickname, or tag')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setDMPermission(false)
        .addStringOption(opt =>
            opt.setName('query')
                .setDescription('Search text (matched against username and nickname)')
                .setMinLength(2)
                .setRequired(true)
        )
        .addRoleOption(opt =>
            opt.setName('role')
                .setDescription('Only search members who have this role')
                .setRequired(false)
        )
        .addBooleanOption(opt =>
            opt.setName('exact')
                .setDescription('Exact match only (default: partial/contains match)')
                .setRequired(false)
        ),

    async execute(interaction, _config, _client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const query    = interaction.options.getString('query').trim();
            const roleFilter = interaction.options.getRole('role') ?? null;
            const exact    = interaction.options.getBoolean('exact') ?? false;
            const guild    = interaction.guild;

            // Fetch all members (needed for accurate results — warns on large servers)
            let members;
            const memberCount = guild.memberCount;
            if (memberCount > 5000) {
                // Use cache only for very large guilds to avoid rate limits
                members = [...guild.members.cache.values()];
            } else {
                await guild.members.fetch();
                members = [...guild.members.cache.values()];
            }

            const needle = query.toLowerCase();

            const matches = members.filter(m => {
                // Role filter
                if (roleFilter && !m.roles.cache.has(roleFilter.id)) return false;

                const username = m.user.username.toLowerCase();
                const tag      = m.user.tag.toLowerCase();
                const nick     = (m.nickname ?? '').toLowerCase();

                if (exact) {
                    return username === needle || tag === needle || nick === needle;
                }
                return username.includes(needle) || tag.includes(needle) || nick.includes(needle);
            });

            if (matches.length === 0) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: '🔍 No Results',
                        description: `No members found matching \`${query}\`${roleFilter ? ` in role ${roleFilter}` : ''}.`,
                        color: 'warning',
                    })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const MAX_SHOW = 20;
            const shown  = matches.slice(0, MAX_SHOW);
            const extra  = matches.length - MAX_SHOW;

            const lines = shown.map((m, i) => {
                const nick = m.nickname ? ` *(${m.nickname})*` : '';
                const joined = m.joinedAt ? `<t:${Math.floor(m.joinedAt.getTime() / 1000)}:R>` : '—';
                const topRole = m.roles.highest.id !== guild.id ? `<@&${m.roles.highest.id}>` : '@everyone';
                return `**${i + 1}.** \`${m.user.tag}\`${nick} · ID \`${m.user.id}\`\n   └ Joined ${joined} · Top role: ${topRole}`;
            });

            const embed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({ name: `🔍 Member Search — "${query}"` })
                .addFields({
                    name: `Found ${matches.length} member${matches.length !== 1 ? 's' : ''}${roleFilter ? ` with role ${roleFilter.name}` : ''}${matches.length > MAX_SHOW ? ` (showing first ${MAX_SHOW})` : ''}`,
                    value: lines.join('\n'),
                    inline: false,
                });

            if (extra > 0) {
                embed.addFields({
                    name: '…and more',
                    value: `${extra} more result${extra !== 1 ? 's' : ''} — narrow your search to see them.`,
                    inline: false,
                });
            }

            if (memberCount > 5000) {
                embed.setFooter({ text: `⚠️ Large server (${memberCount.toLocaleString()} members) — results are from cached members only` });
            } else {
                embed.setFooter({ text: `Searched ${members.length.toLocaleString()} members · Requested by ${interaction.user.tag}` });
            }

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed], flags: MessageFlags.Ephemeral });

            logger.info('Find command executed', {
                guildId: guild.id,
                userId: interaction.user.id,
                query,
                results: matches.length,
            });

        } catch (error) {
            logger.error('Find command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Error', description: 'Could not complete the search.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
