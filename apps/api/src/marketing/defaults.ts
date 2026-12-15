/** The layout and emails that come with the back office: used until someone publishes their own text, and staff can always go back. */
import type { TemplateText } from "./templates.js";

const p = (text: string) => `<p style="margin:0 0 16px;">${text}</p>`;
const heading = (text: string) => `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#16202a;">${text}</h1>`;
const line = (label: string, field: string, bold = false) =>
  `  <tr>
    <td style="padding:4px 0;${bold ? "font-weight:bold;" : "color:#5a6672;"}">${label}</td>
    <td align="right" style="padding:4px 0;${bold ? "font-weight:bold;" : ""}">{{${field}}}</td>
  </tr>`;

const TOTALS = `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;font-size:15px;">
${line("Products", "subtotal")}
${line("Shipping", "shipping_cost")}
{{#discount}}
${line("Discount", "discount")}
{{/discount}}
${line("Total", "total", true)}
</table>`;

const ADDRESS = `{{#shipping_address}}
<p style="margin:0 0 4px;font-weight:bold;">Delivery address</p>
${p("{{shipping_address}}")}
{{/shipping_address}}`;

const body = (...parts: string[]) => `${parts.join("\n\n")}\n`;
const HELLO = p("Hello {{customer_name}},");

/** Where a new template starts when nothing is copied. */
export const BLANK: TemplateText = { subject: "", html: body(HELLO, p("Write your message here.")) };

/** By template key. */
export const ORIGINALS = {
  layout: {
    subject: "",
    html: `<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{{subject}}</title>
  <style>
    @media (max-width: 480px) { .card { padding: 24px 18px !important; } }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#eef1f4;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eef1f4;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#2a3642;">

          <!-- Header: replace the name with your logo if you like -->
          <tr>
            <td style="padding:0 4px 16px;font-size:20px;font-weight:bold;color:#16202a;">{{store_name}}</td>
          </tr>

          <!-- The email itself -->
          <tr>
            <td class="card" style="padding:32px;background-color:#ffffff;border-radius:10px;">{{content}}</td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:20px 4px;font-size:13px;color:#5a6672;">
              {{#store_email}}Questions? Write to <a href="mailto:{{store_email}}" style="color:#1d6b57;">{{store_email}}</a>.<br>{{/store_email}}
              {{store_name}}{{#store_address}}, {{store_address}}{{/store_address}}
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`,
  },
  order_placed: {
    subject: "We received your order #{{order_number}}",
    html: body(heading("Thank you for your order"), HELLO, p("We received order <strong>#{{order_number}}</strong> on {{order_date}}. Here is what you ordered:"), "{{order_items}}", TOTALS, ADDRESS),
  },
  order_paid: {
    subject: "Payment received for order #{{order_number}}",
    html: body(
      heading("We received your payment"),
      HELLO,
      p("Thank you. We received <strong>{{total}}</strong> for order #{{order_number}}{{#payment_method}} ({{payment_method}}){{/payment_method}}."),
      "{{order_items}}",
      TOTALS,
    ),
  },
  order_shipped: {
    subject: "Your order #{{order_number}} is on its way",
    html: body(
      heading("Your order is on its way"),
      HELLO,
      p("Order #{{order_number}} has left our store."),
      `{{#carrier}}\n${p("Carrier: <strong>{{carrier}}</strong>")}\n{{/carrier}}`,
      `{{#tracking_number}}\n${p("Tracking number: <strong>{{tracking_number}}</strong>")}\n{{/tracking_number}}`,
      "{{order_items}}",
      ADDRESS,
    ),
  },
  order_delivered: {
    subject: "Your order #{{order_number}} was delivered",
    html: body(heading("Your order was delivered"), HELLO, p("Order #{{order_number}} was delivered. We hope you enjoy it."), "{{order_items}}", p("Is something wrong or missing? Please contact us and we will help.")),
  },
  order_refunded: {
    subject: "Refund for order #{{order_number}}",
    html: body(
      heading("Your refund"),
      HELLO,
      p("We refunded <strong>{{refund_amount}}</strong> for order #{{order_number}}. Depending on how you paid, it can take a few days to arrive."),
      p("Refunded in all for this order: {{refunded_total}} of {{total}}."),
    ),
  },
  order_cancelled: {
    subject: "Your order #{{order_number}} was cancelled",
    html: body(heading("Your order was cancelled"), HELLO, p("Order #{{order_number}} was cancelled and won't be sent."), "{{order_items}}", p("Didn't expect this? Please contact us and we will help.")),
  },
} satisfies Record<string, TemplateText>;

export const originalOf = (key: string): TemplateText | null => (Object.hasOwn(ORIGINALS, key) ? ORIGINALS[key as keyof typeof ORIGINALS] : null);
