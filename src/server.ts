import dotenv from "dotenv";
dotenv.config();

import http from "http";
import app from "./app";
import { initSocket } from "./socket";
import { startAutoConfirmDeliveriesJob } from "./jobs/auto-confirm-deliveries.job";
import { startBirthdayRemindersJob } from "./jobs/birthday-reminders.job";
import { startSellerRemindersJob } from "./jobs/seller-reminders.job";
import { startShoppingAlertsJob } from "./jobs/shopping-alerts.job";
import { startProfileRemindersJob } from "./jobs/profile-reminders.job";
import { startGiftExpiryJob } from "./jobs/gift-expiry.job";
import { startSellerAgreementUpdateJob } from "./jobs/seller-agreement-update.job";
import { startPayoutsJob } from "./jobs/payouts.job";
import { startPayoutTermsUpdateJob } from "./jobs/payout-terms-update.job";
import { startLiveJob } from "./jobs/live.job";
import { startReviewRemindersJob } from "./jobs/review-reminders.job";
import { startRelistUpdatedProductsJob } from "./jobs/relist-updated-products.job";
import { startGroupGiftExpiryJob } from "./jobs/group-gift-expiry.job";
import { startWinbackRemindersJob } from "./jobs/winback-reminders.job";
import { startLeadFollowUpsJob } from "./jobs/lead-follow-ups.job";

const PORT = process.env.PORT || 5000;

// Create HTTP server from Express app
const server = http.createServer(app);

// Initialize Socket.IO
initSocket(server);

// Start server
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  startAutoConfirmDeliveriesJob();
  startBirthdayRemindersJob();
  startSellerRemindersJob();
  startShoppingAlertsJob();
  startProfileRemindersJob();
  startGiftExpiryJob();
  startSellerAgreementUpdateJob();
  startPayoutsJob();
  startPayoutTermsUpdateJob();
  startLiveJob();
  startReviewRemindersJob();
  startRelistUpdatedProductsJob();
  startGroupGiftExpiryJob();
  startWinbackRemindersJob();
  startLeadFollowUpsJob();
});