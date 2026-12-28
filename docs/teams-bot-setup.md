# Setting up the Arusheefee Bandeyri bot in Teams

For the Microsoft 365 administrator.

Arusheefee Bandeyri is the National Archives' budget portal. We want it to message staff in Teams when a payment voucher, petty cash record or other request is waiting for them. To do that, it needs a bot in our Microsoft 365 organisation.

**What the bot can do**

- It sends one-to-one messages to staff who have the app installed. Each message gives the type of request, its number, what's needed, who it's from and a link to the portal. It leaves out amounts and vendors.
- It can't read chats, files, mail or the staff directory, and it asks for no Microsoft 365 permissions.
- It doesn't need an Azure subscription and has no licence cost.

**What you need**

- A Teams Administrator or Global Administrator account for part 2.
- A shared IT account for part 1. Microsoft says a bot made this way can be managed only by the account that created it, so please don't use a personal one.

There are two parts. The portal team has a step to do between them.

## Part 1: Create the bot

1. Sign in to <https://dev.teams.microsoft.com> with the shared IT account.
2. Go to **Tools** > **Bot management** > **New Bot**. Name it `Arusheefee Bandeyri` and select **Add**.
   If this is refused, the account probably isn't allowed to register applications in Microsoft Entra. Allow it, or use an account that is.
3. Leave the endpoint address empty. The bot only sends messages, so it has nowhere to receive them.
4. Open the bot, find **Client secrets** and add one. Copy it straight away, because it may be shown only once. Microsoft's help pages don't describe this screen, so the wording may differ slightly.
5. If an expiry date is shown, put a reminder in the IT calendar for two weeks before it. Messages stop when the secret expires.
6. Give the portal team:
   - the **bot ID**, which isn't secret;
   - the **client secret** and its expiry date. Treat the secret like a password: use a password manager or hand it over in person, not by chat or email.

The portal team will send you back a file called `arusheefee-bandeyri-teams.zip`.

## Part 2: Add the app to Teams

### Upload it

1. Sign in to <https://admin.teams.microsoft.com>.
2. Go to **Teams apps** > **Manage apps** > **Upload new app** > **Upload**, and choose the zip file.
3. Open the app and check that it isn't blocked.

### Install it for one person first

Install it only for the person the portal team names. They will test it before anyone else gets messages.

Your admin center has one of these two ways to do it:

- **If the app's page has a "Users and groups" tab:**
  1. Under **Availability**, select **Edit availability** and make the app available to that person.
  2. Under **Installs**, select **Install app**, choose the person and select **Apply**.
- **If it doesn't:**
  1. Go to **Teams apps** > **Setup policies** and select **Add** to make a new policy.
  2. Under **Installed apps**, select **Add apps**, add Arusheefee Bandeyri and save.
  3. Assign the policy to that person. If they already have a custom setup policy, add the app to that one instead, because a person can have only one.

This is often done within a few hours, but Microsoft says it can take up to 24 hours, and in rare cases longer.

### Install it for everyone

When the portal team confirms the test worked, repeat the same steps for all staff who use the portal. With setup policies, add the app to the **Global** policy and to any custom policies your staff are on.

## Later on

| When | What to do |
|---|---|
| The client secret is about to expire | Add a new secret to the same bot and send it to the portal team. Delete the old one after they confirm the change. |
| Someone joins | If the app is installed for everyone, nothing. Otherwise, install it for them. |
| The secret may have been seen by someone else | Delete it straight away, add a new one and tell the portal team. |
| You want to stop all messages | Block the app in **Manage apps**. The portal keeps working without it. |

## If something doesn't work

| What you see | Likely cause |
|---|---|
| The portal says Microsoft didn't accept the bot's ID or client secret | The secret has expired, was deleted or was copied incompletely. |
| The portal lists someone as not having the Teams app | The install hasn't reached them yet, or they aren't in the group or policy. Ask them to quit Teams completely and reopen it first; that often fixes it. |
| The portal lists someone as having blocked the bot | They blocked it in Teams and need to unblock it there. |
