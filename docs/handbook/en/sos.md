# SOS

With SOS, a member alerts their friends on Queer Guide and, where possible, shares their location. This page explains what you need to know about it as an admin. The guide for members is in the app at `/sos`.

## The essentials

- **SOS is not an emergency call.** It does not call the police, an ambulance or a hotline.
- **Nobody at Queer Guide watches it.** Admins are not told when someone sends an SOS, and there is no list of them in the admin area.
- **Never promise that an SOS will arrive.** It needs an internet connection, and the recipients have to notice it.

## What happens when someone sends an SOS

1. The member opens the Hub menu, taps **SOS** at the top centre and confirms. Members without friends on Queer Guide do not see the button.
2. The device tries for up to 5 seconds to find the location. If that fails, the SOS is sent without it. The member then sees whether it was included.
3. The server decides who receives the SOS. These are always accepted friends, and never anyone where a block exists.
4. Every recipient gets an inbox alert and, where turned on, a push notification.
5. The alert opens a page with the name, time and location. From there they can send a message.

The next SOS is possible after 5 minutes. The server enforces this. With **Practice SOS** above the list of SOS contacts, members can try the steps. It sends nothing and does not start the 5 minutes.

## How an SOS ends

1. Once the person is safe, they tap **I am okay** on the page of their SOS. Everyone alerted is told and asked to speak with them. The SOS stays open.
2. Whoever takes care of it taps **I will get in touch**. The others then see that person's name.
3. After the conversation they tap **I have spoken** and choose **All good** or **Still needs help**.
4. With **All good**, the SOS has ended, everyone gets the all clear, and the location is deleted. With **Still needs help**, the SOS stays open and the others are notified again.
5. If nobody confirms a conversation for about 15 minutes, everyone is reminded once.

The person who sent the SOS cannot end it alone, so nobody can force them to. The app cannot check whether a conversation really took place. After 7 days, answers are no longer possible.

## Who receives an SOS

Members set this in the profile menu under **SOS contacts**, where every friend has a switch. The same list is in Hub → Friends → SOS contacts and in Settings → Sign-in & security. The confirmation before sending says who is alerted.

| Setting | Who is alerted |
| --- | --- |
| Nothing changed yet | all friends |
| Some people switched off | all other friends |
| “Only chosen people” set in the past | only the people who are switched on |
| Everyone switched off | **nobody**; the app warns about this |

- Before a friend request is sent or accepted, the app asks whether that person should get the SOS. After “No” they stay switched off.
- People who are switched on are told, for an open request only once it is accepted. People who are switched off are not told.
- If the friendship ends or one person blocks the other, the SOS contact is removed.

## Who sees what

| Information | Who sees it | For how long |
| --- | --- | --- |
| Location | sender and recipients, while they are friends | until the all clear, otherwise scheduled hourly deletion after 7 days; monitor delays |
| Everyone who was alerted | the sender only | stays |
| Who is getting in touch and who confirmed the conversation | sender and recipients | stays |
| That an SOS was sent, when and by whom | sender and recipients | stays |
| Push notification on the lock screen | anyone who sees the phone | only “Urgent message”, without name or location |

The download in Settings → Your account contains a member's own SOS settings, sent alerts with their historical recipients, and their own SOS contacts. Received inbox alerts remain in notifications, without the sender's exact location metadata. Having been chosen by someone else is not listed as a contact.

The location is a snapshot and does not follow the person. With discreet notifications on, the lock screen says only that there is a new notification.

Anyone with direct database access could technically read the entries. Do not do that to answer curious or worried questions from third parties. An SOS can reveal where a queer person is right now.

## When someone contacts you

**“I am in danger” or “A friend sent an SOS and I cannot reach her”**
Point them at once to the emergency number of the country the person is in, and to `/help`. Where the police can be a risk for queer people, say so. Do not try to locate the person yourself.

**“My SOS did not arrive”**
Go through these points together:

1. Did a confirmation with the number of friends appear after sending? If not, delivery is unconfirmed; the server may still have received the request. Do not rely on the SOS in an emergency.
2. Is the person switched on under Profile → SOS contacts?
3. Are you still friends?
4. Is the SOS in the recipient's inbox? Then it arrived, and only the push notification was missing.
5. Are push notifications turned on for their device? On an iPhone, the web app has to be added to the home screen first.

**“I cannot see a location”**
Either it was not shared, or it was deleted with the all clear or after 7 days. The page says which. A deleted location cannot be restored in the app.

**“This SOS is not available to you”**
The SOS was not sent to this account, or the friendship has ended. Do not say which one it is: that concerns only the sender.

**“I want to take back my SOS”**
An SOS that was sent cannot be deleted. The person taps **I am okay** and then speaks briefly with one of the people alerted, who confirms the conversation and thereby ends the SOS. They find their SOS in the inbox.

**“Someone is misusing SOS”**
Advise them to block the person. After that, no SOS from them arrives. If that is not enough, check the account under **System → Trust & safety** (`/admin/trust`, admins only).

**“I do not want to be an SOS contact”**
They have to ask the person to switch them off. Alternatively, they can end the friendship.

## What to keep an eye on

**Location deletion.** Under **Data & automation → Automation → Automations** (`/admin/automation/list`) search for “sos” to find the automation **Deletes old sos location data**. It is scheduled every hour to remove stored locations older than 7 days. A delay or failed run can extend storage until the next successful purge. Moderators can see it; only admins can pause it.

- Do not pause it. `/sos` promises members that locations are deleted after 7 days.
- If it shows “Paused” or “Needs attention”, fix it the same day. Otherwise locations are kept longer than promised.

**Reminder after 15 minutes.** The automation **Sends reminders to members** (search for “sos”) runs every 5 minutes and reminds people at most once per SOS. `/sos` promises this too: do not pause it.

**Push notifications.** The server tries to send them up to three times. Once an SOS is more than an hour old, no push notification is sent for it. The sender never gets a push about it, only the inbox entry: their phone may be in someone else's hands. The inbox alert is not affected.

## Known gaps

- **Failed SOS pushes do not appear in the admin area.** The nightly system check only counts failed background jobs overall. If the push service rejects a single device, that is recorded only in the log of the `push-dispatcher` function.

## Before you change anything

The text at `/sos` is a promise to people who may be in danger. If a time limit, the recipients or the push text changes, the feature, `/sos` and this page have to change together, each in German and English.
