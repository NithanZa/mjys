import type { Metadata } from "next";
import { STUDIO } from "../studio";

export const metadata: Metadata = {
    title: "Privacy Policy · MiTR Journey Yoga Studio",
};

export default function PrivacyPage() {
    return (
        <article>
            <h1>Privacy Policy</h1>
            <p className="text-caption text-neutral-text-3">Last updated {STUDIO.policyDate}</p>

            <p>
                {STUDIO.legalName} (&quot;we&quot;) runs this member app for booking yoga classes,
                buying class packages and checking in at the studio. This policy explains what
                personal data we collect, why, and who we share it with. We handle personal data
                under Thailand&apos;s Personal Data Protection Act B.E. 2562 (PDPA).
            </p>

            <h2>What we collect</h2>
            <ul>
                <li>
                    <strong>From your LINE account</strong>, when you sign in with LINE: your LINE
                    user ID, display name and the link to your LINE profile picture. We do not receive your LINE password, friends or chats.
                </li>
                <li>
                    <strong>Your member profile</strong>: name, email address, phone number, date of
                    birth and address.
                </li>
                <li>
                    <strong>Your activity</strong>: class bookings, attendance, class packages, purchases
                    and the milestones you reach.
                </li>
                <li>
                    <strong>Payment slips</strong>: images of bank transfer or PromptPay slips you upload
                    to pay for packages or special classes. We do not collect card or bank login details.
                </li>
                <li>
                    <strong>Technical data</strong>: your IP address, used to limit repeated sign-in
                    attempts.
                </li>
            </ul>

            <h2>Why we use it</h2>
            <ul>
                <li>To create your member account and recognise you when you return.</li>
                <li>To take bookings, track your class balance and check you in with your member pass.</li>
                <li>To confirm your payments.</li>
                <li>To contact you about your bookings and account.</li>
                <li>To keep the service secure.</li>
                <li>
                    To show your first name and LINE picture to other members of the same class (see{" "}
                    <a href="#whos-going">Who&apos;s going</a>).
                </li>
            </ul>
            <p>
                We rely on our contract with you to provide the service, and on our legitimate interest
                in keeping it secure. The Who&apos;s going list relies on our legitimate interest in
                running a friendly class community, and you can object to it at any time. We do not
                sell your data or use it for advertising.
            </p>

            <h2 id="whos-going">Who&apos;s going</h2>
            <p>Each class page shows who is booked into that class.</p>
            <ul>
                <li>
                    <strong>What we show</strong>: your first name (the first word of the name on your
                    profile) and your LINE profile picture.
                </li>
                <li>
                    <strong>Who sees it</strong>: other signed-in members who open the page of a class
                    you&apos;re booked into. People who aren&apos;t signed in only see how many are
                    going. We never show your surname, contact details or LINE ID.
                </li>
                <li>
                    <strong>Why</strong>: so members can see who is coming to class.
                </li>
                <li>
                    <strong>Legal basis</strong>: our legitimate interest in running a friendly class
                    community. You&apos;re not shown until you&apos;ve seen this notice in the app.
                </li>
                <li>
                    <strong>How to opt out</strong>: turn off &ldquo;Show me in Who&apos;s going&rdquo;
                    in Profile, or contact us. It takes effect immediately, and we delete the stored
                    picture link.
                </li>
                <li>
                    <strong>Purpose limit</strong>: we keep and refresh the picture link only for this
                    list, only while you&apos;re shown in it, and update it each time you sign in.
                </li>
                <li>
                    <strong>Cached copies</strong>: our hosting provider may keep a resized copy of the
                    picture in its image cache for a few hours.
                </li>
            </ul>

            <h2>Who we share it with</h2>
            <p>We share personal data only with the providers that run this service for us:</p>
            <ul>
                <li>
                    <strong>LY Corporation</strong> (LINE), which provides LINE Login and the LINE MINI
                    App platform. LY Corporation receives the data described in its own LINE terms when
                    you sign in.
                </li>
                <li>
                    <strong>Supabase Inc.</strong>, which hosts our database, payment slip storage and
                    sign-in emails.
                </li>
                <li>
                    <strong>Upstash Inc.</strong>, which processes IP addresses and email addresses to
                    limit repeated sign-in attempts.
                </li>
                <li>Our website hosting provider, which serves the app.</li>
            </ul>
            <p>
                Some of these providers store data outside Thailand. They process it only on our
                instructions.
            </p>

            <h2>How long we keep it</h2>
            <p>
                We keep your data while your account is active. When you delete your account from your
                profile page, we delete your member profile, bookings, attendance, packages and purchase
                records. Uploaded payment slip images are kept as payment records. Contact us to have
                them removed. We delete your picture link when you opt out of Who&apos;s going or delete
                your account.
            </p>

            <h2>Your rights</h2>
            <p>
                You can ask to see, correct, export or delete your data, object to how we use it, or
                withdraw consent. You can delete your account yourself from the profile page, and you can stop being shown
                in Who&apos;s going from your profile page. For
                anything else, contact us below. You can also complain to Thailand&apos;s Personal Data
                Protection Committee.
            </p>

            <h2>Contact us</h2>
            <ul>
                <li>{STUDIO.legalName}</li>
                <li>{STUDIO.address}</li>
                <li>Phone {STUDIO.phone}</li>
                <li>LINE {STUDIO.lineId}</li>
            </ul>
        </article>
    );
}
