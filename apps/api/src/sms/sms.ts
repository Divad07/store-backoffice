import { config } from "../config.js";

/**
 * Minimal SMS sender. Only the "console" driver exists for now: texts are printed to
 * the API logs, like emails with MAIL_DRIVER=console. To send real texts, add a driver
 * here (Twilio, Vonage, Semaphore...) and a value for SMS_DRIVER in config.ts.
 */
export async function sendSms(to: string, text: string): Promise<void> {
  switch (config.SMS_DRIVER) {
    case "console": {
      const line = "-".repeat(72);
      console.log(`\n${line}\n[sms] To: ${to}\n\n${text}\n${line}\n`);
      return;
    }
  }
}
