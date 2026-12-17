import { sendLeadFollowUpRemindersService } from "../modules/lead/lead.service";

// Admin -> Leads: reminds the admin who set a follow-up date when it comes
// round. Every 15 minutes, any time of day.
const INTERVAL_MS = 15 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 3 * 60 * 1000;

let running = false;

const run = async () => {
  if (running) return;
  running = true;
  try {
    const sent = await sendLeadFollowUpRemindersService();
    if (sent > 0) console.log(`Sent ${sent} lead follow-up reminder(s).`);
  } catch (error) {
    console.error("Lead follow-ups job failed:", error);
  } finally {
    running = false;
  }
};

export const startLeadFollowUpsJob = () => {
  setTimeout(run, FIRST_RUN_DELAY_MS).unref();
  setInterval(run, INTERVAL_MS).unref();
};
