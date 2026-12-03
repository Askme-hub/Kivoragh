import { createFileRoute } from "@tanstack/react-router";
import { InfoPage, InfoSection } from "@/components/InfoPage";

export const Route = createFileRoute("/privacy")({
  component: Privacy,
  head: () => ({
    meta: [
      { title: "Privacy Policy – Kivora Ghana" },
      { name: "description", content: "How Kivora Ghana collects, uses, shares and protects your personal information." },
      { property: "og:title", content: "Privacy Policy – Kivora Ghana" },
      { property: "og:description", content: "How Kivora collects, uses and protects your personal information." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Privacy() {
  return (
    <InfoPage title="Privacy Policy" intro="Last updated: December 2026. Your data stays yours — here is exactly how we handle it.">
      <InfoSection heading="What we collect">
        <p>Account details (name, email, phone, profile photo), delivery addresses, order history, and messages you send us.</p>
        <p>If you choose to save a location pin, we store its coordinates with your delivery address. Location permission and map viewing are optional; you may enter a written address instead. A confirmed destination is also stored with your order so it can be fulfilled.</p>
        <p>Technical data such as device type and pages visited, used to keep the app fast and secure.</p>
      </InfoSection>
      <InfoSection heading="How we use it">
        <p>To process orders, arrange delivery, send order SMS and inbox updates, prevent fraud and improve Kivora.</p>
      </InfoSection>
      <InfoSection heading="Who we share it with">
        <p>Sellers responsible for your order can access delivery details, including your name, phone number, written address and confirmed order destination coordinates when provided. Seller-configured public pickup locations may be displayed to shoppers.</p>
        <p>Moolre and, where available, Paystack process payments; BulkSMSGhana delivers order SMS. We never sell your data.</p>
        <p>When you open an interactive street map, the configured mapping provider receives requests for the displayed area and technical connection data such as your IP address. Where Geoapify is configured, its <a href="https://www.geoapify.com/privacy-policy/" target="_blank" rel="noopener noreferrer" className="underline">privacy policy</a> applies to its service. GPS capture without a street map does not request map tiles. Opening an external directions link shares the destination with Google Maps. These actions are optional.</p>
      </InfoSection>
      <InfoSection heading="Cookies and storage">
        <p>We use local storage for your cart, theme preference and sign-in session. No advertising trackers.</p>
      </InfoSection>
      <InfoSection heading="Your rights">
        <p>You can view and edit your details and remove saved location pins in Account Settings. Previously placed orders retain their destination snapshot. You can request deletion of your account by emailing support@kivoragh.shop.</p>
      </InfoSection>
      <InfoSection heading="Security">
        <p>Data is encrypted in transit and protected by row-level access rules so only you and authorised staff can read your records.</p>
      </InfoSection>
      <InfoSection heading="Contact">
        <p>Privacy questions: support@kivoragh.shop, Accra, Ghana.</p>
      </InfoSection>
    </InfoPage>
  );
}
