export type Priority = 'High' | 'Normal' | 'Low'

export type Ticket = {
  id: string
  name: string
  company: string
  subject: string
  message: string
  category: string
  priority: Priority
  agent: 'Iris' | 'Theo'
  age: number
}

export type Article = {
  id: string
  title: string
  category: string
  terms: string[][]
  excerpt: string
  fix: string
}

// All scenarios and organizations below are synthetic demo fixtures.
export const articles: Article[] = [
  {
    id: 'export-large-project',
    title: 'Export a large project in smaller batches',
    category: 'Exports',
    terms: [['csv', 'export'], ['99', 'stuck', 'stalls']],
    excerpt: 'A large task export can stall near completion when its date range includes the entire project history.',
    fix: 'Export the project in smaller date ranges using the task date filter. Download each range separately, then combine the CSV files with a single header row.',
  },
  {
    id: 'slack-channel-access',
    title: 'Restore notifications to a Slack channel',
    category: 'Integrations',
    terms: [['slack'], ['notifications', 'alerts']],
    excerpt: 'Orbit needs access to the selected Slack channel, including a fresh invitation after a channel becomes private.',
    fix: 'Invite the Orbit app to the affected Slack channel. Reconnect that channel in Settings → Integrations, then send a test notification.',
  },
  {
    id: 'invite-existing-account',
    title: 'Invite a teammate who already has an account',
    category: 'Members',
    terms: [['invite', 'invitation', 'inviting'], ['already', 'existing']],
    excerpt: 'An existing Orbit account joins a second workspace through a workspace invitation, without creating another account.',
    fix: 'Send a workspace invitation from Settings → Members using the teammate’s existing account address. Ask them to sign in to that account before opening the invitation.',
  },
  {
    id: 'billing-pending-hold',
    title: 'Distinguish a pending hold from a second charge',
    category: 'Billing',
    terms: [['charge', 'charged'], ['duplicate', 'twice', 'two']],
    excerpt: 'The sandbox billing view can show one settled payment alongside a pending authorization for the same invoice.',
    fix: 'Compare the two statuses on the sandbox invoice. If one is Pending and one is Settled, use the settled entry as the payment record. Report both transaction IDs if both are Settled.',
  },
  {
    id: 'timezone-due-dates',
    title: 'Align task due times with your timezone',
    category: 'Tasks',
    terms: [['due', 'deadline'], ['timezone', 'time zone']],
    excerpt: 'Task due times are displayed in each member’s profile timezone, which may differ from the workspace default.',
    fix: 'Set your local timezone in Profile → Preferences and refresh the task. Check the task’s explicit due time before changing its deadline for other members.',
  },
  {
    id: 'domain-verification',
    title: 'Verify a custom domain with a TXT record',
    category: 'Workspace',
    terms: [['domain'], ['txt', 'verification', 'verify']],
    excerpt: 'Domain verification checks the TXT record at the exact host shown in workspace settings.',
    fix: 'Copy the TXT host and value from Settings → Domains into your DNS provider without adding the domain twice. Wait for the record to propagate, then select Verify again.',
  },
  {
    id: 'search-archived-tasks',
    title: 'Include archived tasks in search',
    category: 'Search',
    terms: [['search'], ['archived', 'archive']],
    excerpt: 'Search excludes archived tasks by default, even when an old task link remains accessible.',
    fix: 'Enable Include archived in the search filters and run the search again. Select the relevant workspace if the task still does not appear.',
  },
  {
    id: 'upload-file-limit',
    title: 'Reduce an attachment above the upload limit',
    category: 'Files',
    terms: [['upload', 'attachment'], ['100 mb', '100mb', 'too large']],
    excerpt: 'The 100 MB attachment limit applies to each file before uploading.',
    fix: 'Compress or split the file so each attachment is under 100 MB. For a larger original, share a link from your team’s file storage in the task instead.',
  },
  {
    id: 'guest-project-access',
    title: 'Give a guest access to a specific project',
    category: 'Permissions',
    terms: [['guest'], ['project', 'projects']],
    excerpt: 'A guest can access only projects explicitly shared with them, even when they have joined the workspace.',
    fix: 'Open the project’s Share menu and add the guest directly. Choose Viewer or Commenter, then have the guest reopen the project link.',
  },
  {
    id: 'restore-deleted-task',
    title: 'Restore a recently deleted task',
    category: 'Tasks',
    terms: [['deleted', 'trash'], ['restore', 'recover', 'undo']],
    excerpt: 'Deleted tasks remain in workspace Trash for 30 days before permanent removal.',
    fix: 'Open Workspace → Trash and select the deleted task. Choose Restore within 30 days of deletion to return it to its original project.',
  },
  {
    id: 'two-factor-recovery',
    title: 'Sign in after losing an authenticator',
    category: 'Account',
    terms: [['authenticator', '2fa'], ['lost', 'new phone', 'recovery']],
    excerpt: 'A saved recovery code can replace an authenticator code for a single sign-in.',
    fix: 'Select Use a recovery code on the sign-in screen and enter one unused saved code. Once signed in, replace the authenticator in Account → Security and save the new recovery codes.',
  },
  {
    id: 'calendar-feed-refresh',
    title: 'Refresh a subscribed task calendar',
    category: 'Integrations',
    terms: [['calendar'], ['feed', 'subscription', 'subscribe']],
    excerpt: 'Calendar subscriptions are read-only, and the calendar provider controls how often the feed refreshes.',
    fix: 'Refresh the subscription in your calendar app and confirm you used Orbit’s calendar feed URL. Allow the provider’s refresh interval to pass before checking a recently changed task again.',
  },
]

type Seed = Pick<Ticket, 'name' | 'company' | 'subject' | 'message' | 'priority'>

// Each round presents the same twelve issue families in a different customer's words.
const rounds: Seed[][] = [
  [
    { name: 'Maya Chen', company: 'Forma Studio', subject: 'CSV export stuck at 99%', message: 'I’m exporting all tasks from a large project and the CSV is stuck at 99%. I’ve tried twice already, with the same result.', priority: 'High' },
    { name: 'Niko Vale', company: 'Cedarwave', subject: 'Slack notifications went quiet', message: 'Our Slack notifications stopped after we made the delivery channel private yesterday. Task updates still appear in Orbit.', priority: 'High' },
    { name: 'Tessa Lorn', company: 'Mossline Works', subject: 'Invite an existing Orbit member', message: 'I’m inviting a teammate who already uses Orbit with another workspace. Should I use their existing account for our invitation?', priority: 'Normal' },
    { name: 'Arlo Fen', company: 'Northkettle', subject: 'Duplicate charge in billing view', message: 'The sandbox billing UI shows a duplicate charge for our December invoice. One entry says Pending and the other says Settled.', priority: 'High' },
    { name: 'Lina Venn', company: 'Paperlane', subject: 'Due times shifted after travel', message: 'My task due times look an hour late since I traveled. Could my profile timezone be causing this?', priority: 'Normal' },
    { name: 'Oren Pike', company: 'Fablegrid', subject: 'Custom domain will not verify', message: 'I added the TXT record for our custom domain this morning, but verification still fails. The DNS form added our domain to the host automatically.', priority: 'Normal' },
    { name: 'Suri Dale', company: 'Brindle Labs', subject: 'Search misses last quarter tasks', message: 'Search finds current work but none of our archived tasks from September. I can still open one from an old link.', priority: 'Low' },
    { name: 'Evan Rook', company: 'Ternfield', subject: 'Video attachment is too large', message: 'The upload says our launch video is too large. It is 146 MB, and the team needs it on the review task.', priority: 'Normal' },
    { name: 'Mira Solen', company: 'Loamlight', subject: 'Guest cannot open our project', message: 'Our guest joined the workspace but cannot open the client project. I expected the workspace invitation to give them access.', priority: 'High' },
    { name: 'Ivo Marsh', company: 'Copperfern', subject: 'Recover a task deleted today', message: 'I deleted the wrong task while cleaning up this morning. Can I recover it along with its place in the project?', priority: 'High' },
    { name: 'Zara Flint', company: 'Quillmere', subject: 'Lost access to authenticator', message: 'I lost my phone and cannot get an authenticator code to sign in. I still have the recovery codes I saved during setup.', priority: 'High' },
    { name: 'Remy Holt', company: 'Wrenforge', subject: 'Calendar feed still shows Friday', message: 'I moved a task to Monday, but our calendar feed still shows Friday. Is there a way to refresh the subscription?', priority: 'Low' },
  ],
  [
    { name: 'Ada Corven', company: 'Juniper Loom', subject: 'Project CSV stalls near the end', message: 'Our CSV export stalls when we include the full year of tasks. A single month finishes, but we need the complete history.', priority: 'Normal' },
    { name: 'Finn Aster', company: 'Softstone', subject: 'No Slack alerts in private channel', message: 'We get no Slack alerts in the new private channel. The integration still looks connected in workspace settings.', priority: 'Normal' },
    { name: 'Nell Rowan', company: 'Beaconfold', subject: 'Teammate invitation needs guidance', message: 'A new teammate has an existing Orbit account from a previous team. What is the right invitation flow to bring them into our workspace?', priority: 'Low' },
    { name: 'Cato Linn', company: 'Driftpaper', subject: 'Sandbox invoice appears twice', message: 'It looks like we were charged twice in the sandbox billing UI for the November renewal. I see two rows against one invoice.', priority: 'Normal' },
    { name: 'Esme Tor', company: 'Fieldnest', subject: 'Deadline time differs for coworkers', message: 'The same deadline shows 9 AM for me and 10 AM for my coworker. We are comparing the task while using a different time zone in each profile.', priority: 'Normal' },
    { name: 'Otis Ren', company: 'Thimblepark', subject: 'Domain TXT check remains pending', message: 'Our domain is still pending verification after adding the TXT value. I may have entered the full domain where the DNS provider wanted only a host.', priority: 'Low' },
    { name: 'Dara Wells', company: 'Pineframe', subject: 'Old archived work missing in search', message: 'I need to search archived tasks for our October retrospective. Searching an exact task title returns no results.', priority: 'Normal' },
    { name: 'Lev Arden', company: 'Quietbeam', subject: 'Upload blocked for design bundle', message: 'Our 122 MB design bundle will not upload. The error mentions a 100 MB attachment limit. What is the best way to share it?', priority: 'Normal' },
    { name: 'Una Crest', company: 'Cloudspindle', subject: 'Client guest sees an empty project', message: 'A client guest can sign in but the project link gives an access error. They need to leave comments on this week’s review.', priority: 'High' },
    { name: 'Theo Marn', company: 'Alderloop', subject: 'Undo a deleted planning task', message: 'I need to undo a task I deleted on December 12. Is it still available somewhere in the workspace?', priority: 'Normal' },
    { name: 'Faye Linden', company: 'Kitewell', subject: 'New phone cannot generate 2FA', message: 'I have a new phone and my 2FA app has no Orbit entry. Can I use one of my saved recovery codes to get back in?', priority: 'High' },
    { name: 'Hugo Tarn', company: 'Greenglass', subject: 'Calendar subscription looks stale', message: 'The calendar subscription has not picked up yesterday’s task changes. The dates in Orbit itself are correct.', priority: 'Low' },
  ],
  [
    { name: 'Cleo Voss', company: 'Sablepath', subject: 'Full project export keeps stalling', message: 'The export is stuck on our multi-year project, although a short date window works. We need a CSV covering every task for our handover.', priority: 'High' },
    { name: 'Bram Elin', company: 'Willowmark', subject: 'Slack task notifications missing', message: 'Slack notifications have disappeared from our planning channel. We recently changed that channel’s privacy settings.', priority: 'Normal' },
    { name: 'Rhea Moss', company: 'Threadharbor', subject: 'Add teammate with another workspace', message: 'I want to invite someone who already belongs to a different Orbit workspace. Can they keep the same account when joining ours?', priority: 'Normal' },
    { name: 'Silas Reed', company: 'Larkcanvas', subject: 'Two payments for one sandbox bill', message: 'Our sandbox billing screen lists two entries for the same charge on December 1. How do I tell whether the second payment is only a hold?', priority: 'High' },
    { name: 'Anya Vale', company: 'Hearthpixel', subject: 'Task due time changed on my laptop', message: 'A task due at noon appears at 11 AM on my laptop. My profile timezone seems to be set to the city where I worked last month.', priority: 'Low' },
    { name: 'Kian Bell', company: 'Pebblecove', subject: 'TXT record rejected for our domain', message: 'I copied the verification TXT value for our domain, but the check cannot find it. The host shown by our DNS provider looks repeated.', priority: 'Normal' },
    { name: 'Etta Grove', company: 'Silkbranch', subject: 'Find a task from archived work', message: 'Can search include our archived tasks? We closed the project in August and need to check one of its decisions.', priority: 'Low' },
    { name: 'Luca Fenn', company: 'Bloomrelay', subject: 'Large PDF will not attach to task', message: 'My attachment is a 108 MB PDF and the upload says it is too large. The review team needs access to the original.', priority: 'Normal' },
    { name: 'Alma Wren', company: 'Stonepetal', subject: 'Shared link fails for a guest', message: 'A guest gets a permission error when opening our project link. They accepted the workspace invitation this afternoon.', priority: 'Normal' },
    { name: 'Nora Pell', company: 'Dawnweave', subject: 'Restore task removed last week', message: 'We deleted a task on December 8 and now need to restore it. I still remember which project it belonged to.', priority: 'Normal' },
    { name: 'Davi Fern', company: 'Velvetdock', subject: 'Recovery code after losing phone', message: 'My authenticator was on a lost phone. I have a saved recovery code but cannot find where to use it at sign-in.', priority: 'High' },
    { name: 'Thea Vire', company: 'Acornspan', subject: 'Subscribed calendar has old dates', message: 'Our calendar feed shows old due dates after we rescheduled the sprint yesterday. The subscription was added with the URL from Orbit.', priority: 'Low' },
  ],
]

export const tickets: Ticket[] = rounds.flatMap((round, roundIndex) =>
  round.map((seed, issueIndex) => {
    const index = roundIndex * articles.length + issueIndex
    return {
      ...seed,
      id: String(1048 - index),
      category: articles[issueIndex].category,
      agent: (issueIndex + (roundIndex === 0 ? 0 : 1)) % 2 === 0 ? 'Iris' : 'Theo',
      age: 2 + index * 7,
    }
  }),
)

// Ground truth is deliberately kept outside the ticket objects and matching logic.
export const expected: Record<string, string> = Object.fromEntries(
  tickets.map((ticket, index) => [ticket.id, articles[index % articles.length].id]),
)
