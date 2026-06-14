import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logEvent } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { checkRateLimit } from '../../utils/rateLimiter.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('purge')
        .setDescription('Bulk delete messages from a channel with optional filters')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .setDMPermission(false)
        .addIntegerOption(o =>
            o.setName('amount').setDescription('Number of messages to scan (1–100)').setMinValue(1).setMaxValue(100).setRequired(true)
        )
        .addUserOption(o =>
            o.setName('user').setDescription('Only delete messages from this user').setRequired(false)
        )
        .addStringOption(o =>
            o.setName('filter').setDescription('Type of messages to delete').setRequired(false)
                .addChoices(
                    { name: 'All messages',         value: 'all'         },
                    { name: 'Bots only',            value: 'bots'        },
                    { name: 'Humans only',          value: 'humans'      },
                    { name: 'With attachments',     value: 'attachments' },
                    { name: 'With links/URLs',      value: 'links'       },
                    { name: 'Embeds only',          value: 'embeds'      },
                )
        ),

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) return;

        try {
            const rateLimitKey = `purge_${interaction.user.id}`;
            const isAllowed = await checkRateLimit(rateLimitKey, 5, 60000);
            if (!isAllowed) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '⏳ Rate Limited', description: "You're purging too fast. Please wait a minute before trying again.", color: 'warning' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const amount    = interaction.options.getInteger('amount');
            const userFilter = interaction.options.getUser('user');
            const filter    = interaction.options.getString('filter') ?? 'all';
            const channel   = interaction.channel;

            const URL_REGEX = /https?:\/\/\S+/;

            const fetched = await channel.messages.fetch({ limit: amount });

            let toDelete = [...fetched.values()];

            // Apply user filter
            if (userFilter) {
                toDelete = toDelete.filter(m => m.author.id === userFilter.id);
            }

            // Apply content-type filter
            switch (filter) {
                case 'bots':
                    toDelete = toDelete.filter(m => m.author.bot);
                    break;
                case 'humans':
                    toDelete = toDelete.filter(m => !m.author.bot);
                    break;
                case 'attachments':
                    toDelete = toDelete.filter(m => m.attachments.size > 0);
                    break;
                case 'links':
                    toDelete = toDelete.filter(m => URL_REGEX.test(m.content));
                    break;
                case 'embeds':
                    toDelete = toDelete.filter(m => m.embeds.length > 0);
                    break;
                default:
                    break;
            }

            if (toDelete.length === 0) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: '❌ Nothing to Delete', description: 'No messages matched your filters in the last scan.', color: 'warning' })],
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Discord bulk delete only works on messages < 14 days old
            const TWO_WEEKS = Date.now() - 14 * 24 * 60 * 60 * 1000;
            const eligible = toDelete.filter(m => m.createdTimestamp > TWO_WEEKS);
            const skipped  = toDelete.length - eligible.length;

            const eligibleMap = new Map(eligible.map(m => [m.id, m]));
            const deleted = await channel.bulkDelete(eligibleMap, true);
            const deletedCount = deleted.size;

            await logEvent({
                client,
                guild: interaction.guild,
                event: {
                    action: 'Messages Purged',
                    target: `#${channel.name} (${deletedCount} deleted)`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason: `Filter: ${filter}${userFilter ? `, user: ${userFilter.tag}` : ''}`,
                    metadata: {
                        channelId: channel.id,
                        messageCount: deletedCount,
                        requestedAmount: amount,
                        filter,
                        targetUserId: userFilter?.id ?? null,
                        moderatorId: interaction.user.id,
                    },
                },
            });

            const filterLabel = {
                all: 'All messages', bots: 'Bots only', humans: 'Humans only',
                attachments: 'With attachments', links: 'With links', embeds: 'Embeds only',
            }[filter] ?? filter;

            const responseEmbed = createEmbed({ title: null, description: null })
                .setColor(0x5865F2)
                .setAuthor({ name: '🗑️ Messages Purged' })
                .addFields(
                    { name: '📍 Channel',  value: `${channel}`,                                inline: true  },
                    { name: '✅ Deleted',  value: `\`${deletedCount}\` messages`,              inline: true  },
                    { name: '🔍 Filter',   value: filterLabel,                                  inline: true  },
                );

            if (userFilter) {
                responseEmbed.addFields({ name: '👤 Target User', value: `${userFilter} (\`${userFilter.tag}\`)`, inline: true });
            }
            if (skipped > 0) {
                responseEmbed.addFields({ name: '⏭️ Skipped', value: `\`${skipped}\` messages older than 14 days (Discord limit)`, inline: false });
            }

            responseEmbed.setTimestamp();

            await InteractionHelper.safeEditReply(interaction, { embeds: [responseEmbed], flags: MessageFlags.Ephemeral });

            // Auto-delete after 5 seconds
            setTimeout(() => interaction.deleteReply().catch(() => null), 5000);

        } catch (error) {
            logger.error('Purge command error:', error);
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: '❌ Purge Failed', description: 'Could not delete messages. Note: messages older than 14 days cannot be bulk deleted.', color: 'error' })],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
