import { Events } from "discord.js";
import { logger, startupLog } from "../utils/logger.js";
import config from "../config/application.js";
import { reconcileReactionRoleMessages } from "../services/reactionRoleService.js";
import { processExpiredTempBans } from "../services/tempbanService.js";

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    try {
      client.user.setPresence(config.bot.presence);

      startupLog(`Ready! Logged in as ${client.user.tag}`);
      startupLog(`Serving ${client.guilds.cache.size} guild(s)`);
      startupLog(`Loaded ${client.commands.size} commands`);

      const reconciliationSummary = await reconcileReactionRoleMessages(client);
      startupLog(
        `Reaction role reconciliation: scanned ${reconciliationSummary.scannedMessages}, removed ${reconciliationSummary.removedMessages}, errors ${reconciliationSummary.errors}`
      );

      // Tempban scheduler — process any bans that expired while bot was offline,
      // then check every 60 seconds for new expirations.
      await processExpiredTempBans(client);
      setInterval(() => processExpiredTempBans(client), 60_000);
      startupLog("Tempban scheduler started");
    } catch (error) {
      logger.error("Error in ready event:", error);
    }
  },
};


