import { getFromDb, setInDb, deleteFromDb } from '../utils/database.js';
import { logger } from '../utils/logger.js';

const ACTIVE_KEY = 'tempbans:active';

export async function addTempBan({ guildId, userId, moderatorId, reason, expiresAt }) {
    const entry = { guildId, userId, moderatorId, reason, expiresAt, bannedAt: new Date().toISOString() };

    await setInDb(`tempban:${guildId}:${userId}`, entry);

    const list = await getFromDb(ACTIVE_KEY, []);
    const filtered = list.filter(e => !(e.guildId === guildId && e.userId === userId));
    filtered.push(entry);
    await setInDb(ACTIVE_KEY, filtered);
    return entry;
}

export async function removeTempBan(guildId, userId) {
    await deleteFromDb(`tempban:${guildId}:${userId}`);
    const list = await getFromDb(ACTIVE_KEY, []);
    await setInDb(ACTIVE_KEY, list.filter(e => !(e.guildId === guildId && e.userId === userId)));
}

export async function getActiveTempBans() {
    return getFromDb(ACTIVE_KEY, []);
}

export async function getTempBan(guildId, userId) {
    return getFromDb(`tempban:${guildId}:${userId}`, null);
}

/**
 * Process expired tempbans. Called on startup and every minute.
 * @param {import('discord.js').Client} client
 */
export async function processExpiredTempBans(client) {
    try {
        const active = await getActiveTempBans();
        if (!active.length) return;

        const now  = Date.now();
        const expired = active.filter(e => new Date(e.expiresAt).getTime() <= now);
        if (!expired.length) return;

        for (const entry of expired) {
            try {
                const guild = client.guilds.cache.get(entry.guildId)
                    ?? await client.guilds.fetch(entry.guildId).catch(() => null);

                if (!guild) {
                    await removeTempBan(entry.guildId, entry.userId);
                    continue;
                }

                await guild.bans.remove(entry.userId, 'Temporary ban expired — auto-unban');
                await removeTempBan(entry.guildId, entry.userId);

                // DM the user if possible
                const user = await client.users.fetch(entry.userId).catch(() => null);
                if (user) {
                    await user.send({
                        embeds: [{
                            color: 0x57F287,
                            title: '✅ Temporary Ban Expired',
                            description: `Your temporary ban in **${guild.name}** has expired and you have been automatically unbanned.\n\n**Original reason:** ${entry.reason}`,
                            timestamp: new Date().toISOString(),
                        }],
                    }).catch(() => null);
                }

                logger.info('Tempban expired — user unbanned', {
                    guildId: entry.guildId,
                    userId: entry.userId,
                    expiresAt: entry.expiresAt,
                });

            } catch (err) {
                if (err.code === 10026) {
                    // User not banned — clean up anyway
                    await removeTempBan(entry.guildId, entry.userId).catch(() => null);
                } else {
                    logger.error('Failed to process expired tempban', { error: err.message, entry });
                }
            }
        }
    } catch (error) {
        logger.error('processExpiredTempBans error:', error);
    }
}
