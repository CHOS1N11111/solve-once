import { boardExample, type Lesson } from './learning.ts'

export type Scenario = { lesson: Lesson; fix: string; first: string; repeat: string; exception: string; withdrawn: string }

// Synthetic specialist cases. None are covered by the bundled Orbit playbook.
export const scenarios: Scenario[] = [
  {
    lesson: boardExample.lesson,
    fix: boardExample.fix,
    first: boardExample.subject + '. ' + boardExample.message,
    repeat: 'Our kanban hangs whenever I pin a lane. My teammate can use the list normally, but I cannot move any cards.',
    exception: 'The board freezes when pinning a swimlane, but this laptop is offline and has no connection at all.',
    withdrawn: 'A pinned lane leaves my board frozen again. The connection is healthy and the other views respond immediately.',
  },
  {
    lesson: {
      title: 'One automation creates duplicate tasks',
      conditions: ['automation | workflow rule', 'duplicate tasks | twice | double task', 'status change | status changes'],
      exclusions: ['two separate rules | multiple matching rules'],
    },
    fix: 'Open Automations and edit the affected rule. Set its trigger to Only when status enters the selected value, then save it and test one status transition on a sandbox task.',
    first: 'One automation creates duplicate tasks on a status change. There is only one rule in this workspace, and it happens for every reviewer.',
    repeat: 'A workflow rule runs twice when a status changes. I checked with another team member and they see the same extra task.',
    exception: 'Our automation creates duplicate tasks on a status change, but there are two separate rules configured to perform that action.',
    withdrawn: 'A single automation is producing a double task after each status change. The extra item appears immediately for our whole team.',
  },
  {
    lesson: {
      title: 'Document cursor jumps after closing a comment thread',
      conditions: ['document | doc editor', 'cursor | caret', 'jumps | moves unexpectedly', 'resolve a thread | resolving a thread | close a comment | closing comments'],
      exclusions: ['input method editor | composition mode'],
    },
    fix: 'In the document editor, close the comment sidebar and reopen the document from its parent folder. Reopen the sidebar only after placing the cursor in the document body.',
    first: 'The document cursor jumps to the first line whenever I resolve a thread. It happens with a plain keyboard and no extensions.',
    repeat: 'In the doc editor my caret moves unexpectedly when I close a comment. My colleague gets this on a different machine too.',
    exception: 'The document cursor jumps when resolving a thread, but it only happens while my input method editor is composing a character.',
    withdrawn: 'The caret in our document jumps away from the paragraph after I close a comment. Ordinary typing works until that action.',
  },
  {
    lesson: {
      title: 'Stopped timer shows no recorded minutes',
      conditions: ['time tracker | timer', 'stopped | completed', 'zero minutes | missing minutes | empty duration'],
      exclusions: ['imported entry | manual entry'],
    },
    fix: 'Open Timesheets, select the affected tracked entry and choose Recalculate duration from the entry menu. Confirm its start and stop timestamps before saving the recalculated total.',
    first: 'A stopped timer shows zero minutes even though it ran through a full planning meeting. The entry has both timestamps.',
    repeat: 'The time tracker has missing minutes on a completed session. Another reviewer can see the timestamps but the total is empty.',
    exception: 'The time tracker shows zero minutes for a completed session, but this is an imported entry rather than time captured by Orbit.',
    withdrawn: 'There is an empty duration on my stopped timer again. The start and finish are visible and I was signed in for the whole session.',
  },
  {
    lesson: {
      title: 'Mobile unread badge remains after reading every item',
      conditions: ['mobile | phone app', 'unread badge | unread counter', 'remains | stays | will not clear', 'read every item | read all items | inbox empty | inbox is empty'],
      exclusions: ['offline | sync pending'],
    },
    fix: 'In the Orbit mobile app, open Inbox, switch to All and choose Mark all read. Pull to refresh once, then reopen the inbox to rebuild the unread badge from the synchronized items.',
    first: 'The mobile unread badge remains at four after I read every item. My desktop shows the same inbox with nothing unread.',
    repeat: 'My phone app unread counter will not clear although the inbox is empty. A coworker checked and there are no unseen mentions.',
    exception: 'The mobile unread badge stays visible after I read all items, but the device is offline and sync pending is shown.',
    withdrawn: 'The unread counter in the phone app stays at two after I read every item. New content arrives normally and the connection is stable.',
  },
  {
    lesson: {
      title: 'Formula renders a blank value for an unchecked checkbox',
      conditions: ['formula | calculated field', 'checkbox | boolean field', 'blank | empty result', 'unchecked | false value'],
      exclusions: ['field was deleted | deleted field'],
    },
    fix: 'Edit the calculated field and wrap the checkbox reference in IF, returning an explicit value for both checked and unchecked states. Save the formula and recalculate the table.',
    first: 'Our formula is blank whenever the checkbox is unchecked. The same column has a visible result for checked rows.',
    repeat: 'A calculated field gives an empty result for a false value in the boolean field. Another teammate sees those same gaps.',
    exception: 'The formula is blank for the unchecked checkbox, but the referenced field was deleted yesterday.',
    withdrawn: 'The formula produces an empty result from an unchecked checkbox again. The source column is present and the other rows calculate.',
  },
  {
    lesson: {
      title: 'Dashboard legend retains an old label after renaming',
      conditions: ['dashboard | chart widget', 'legend | series labels', 'old label | previous name | stale name', 'renamed | renaming'],
      exclusions: ['duplicate records | separate categories'],
    },
    fix: 'Open the chart widget settings, clear its selected grouping field and select that field again. Save the widget to rebuild the legend labels from the current category names.',
    first: 'The dashboard legend still displays the old label after we renamed a category. Its underlying task rows all show the new name.',
    repeat: 'A chart widget keeps the previous name in its series labels after renaming our grouping value. The list view has the current wording.',
    exception: 'The dashboard legend shows the old label after renaming, but we still have separate categories using both names.',
    withdrawn: 'Our chart widget legend has a stale name again after the category was renamed. Everyone sees the newer wording in the source table.',
  },
  {
    lesson: {
      title: 'Finished predecessor leaves a dependent task blocked',
      conditions: ['dependency | blocked by', 'predecessor | prerequisite', 'finished | completed', 'still blocked | remains blocked'],
      exclusions: ['actual cycle | circular chain'],
    },
    fix: 'Open the dependent task and edit its dependency condition to Completed. Reselect the finished predecessor, save the dependency and refresh the task status.',
    first: 'A dependency points to a finished predecessor but my task is still blocked. There are no other prerequisite tasks listed.',
    repeat: 'The task remains blocked by a completed prerequisite. My teammate has confirmed that the earlier work is finished.',
    exception: 'The dependency has a completed predecessor and the task remains blocked, but we found an actual cycle in a circular chain of tasks.',
    withdrawn: 'Our dependency is still blocked after its predecessor was completed. This task has just that one prerequisite and no other links.',
  },
  {
    lesson: {
      title: 'Personal saved view loses its chosen ordering',
      conditions: ['saved view | saved filter', 'sort | sorting | ordering', 'resets | reverts | not retained', 'reopen | opening again | reloading'],
      exclusions: ['locked view | read only'],
    },
    fix: 'Open the personal saved view, set the desired sorting and choose Save changes to this view from the view menu. Confirm the view name before closing and reopening it.',
    first: 'The sort on my saved view resets whenever I reopen it. This is my personal view and I can edit its other options.',
    repeat: 'Ordering in a saved filter is not retained after opening again. A coworker tried their personal view and reported the same behavior.',
    exception: 'The saved view sort reverts when I reopen it, but it is a locked view marked read only by its owner.',
    withdrawn: 'Sorting in my saved view reverts after reloading. I own this view and can still change the visible columns.',
  },
  {
    lesson: {
      title: 'Internal task link card has an empty preview',
      conditions: ['link card | link preview', 'task link | internal link', 'blank | empty preview | no title'],
      exclusions: ['restricted task | private task'],
    },
    fix: 'Remove the empty link card and paste the task link as plain text in the same Orbit comment. Select Convert to card from the link menu to regenerate its title and preview.',
    first: 'A link card for an internal link is blank in our team discussion. Everyone in the discussion can open the destination task.',
    repeat: 'The link preview for a task link has no title even though I can open the task directly. My teammate sees the same empty card.',
    exception: 'The link card has an empty preview for an internal link, but the destination is a restricted task I cannot open.',
    withdrawn: 'Our task link has a blank link preview again. Both the author and the rest of the team can open the destination successfully.',
  },
  {
    lesson: {
      title: 'Monthly recurrence skips months without a thirty-first day',
      conditions: ['recurring task | monthly recurrence', '31st | day 31 | thirty first', 'skips | missing occurrence | no new task'],
      exclusions: ['recurrence paused | schedule disabled'],
    },
    fix: 'Open the recurring task template and change the monthly schedule from day 31 to Last day of month. Review the next occurrence shown by Orbit, then save the schedule.',
    first: 'Our recurring task on the 31st skips shorter months. We need one instance every month for the finance checklist.',
    repeat: 'A monthly recurrence set to day 31 has a missing occurrence for April. The team expected a new task that month too.',
    exception: 'The recurring task on the 31st has no new task this month, but recurrence paused is displayed on its template.',
    withdrawn: 'The recurring task for the thirty first skips another shorter month. Its template is active and other recurring work appears normally.',
  },
  {
    lesson: {
      title: 'Enabled daily digest has no selected delivery day',
      conditions: ['daily digest | summary email', 'missing | not arriving | never arrives', 'enabled | turned on'],
      exclusions: ['quiet hours | delivery suspended'],
    },
    fix: 'Open Profile, Email preferences and Daily digest. Select the intended delivery days, choose a delivery time and save, then confirm the next scheduled digest shown in the preferences panel.',
    first: 'My daily digest is enabled but the message is missing every morning. Other Orbit emails arrive and I have checked the spam folder.',
    repeat: 'The summary email never arrives even though it is turned on. My coworker gets ordinary mention emails at the same address.',
    exception: 'The daily digest is enabled and not arriving, but quiet hours cover its scheduled delivery window.',
    withdrawn: 'Our summary email is enabled but not arriving again. Regular Orbit mail reaches the mailbox and there is activity to summarize.',
  },
]
