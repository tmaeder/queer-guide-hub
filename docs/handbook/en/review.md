# Review inbox

The review inbox collects cases a machine should not decide alone: duplicate entries, suggested texts and tags, new entries, reports from members. You find it under **Workspace → Review queue** (`/admin`). This page explains how to work through it.

## The essentials

- **A decision changes real data.** Visitors often see the result at once. The line above the buttons says what will happen.
- **When in doubt, skip.** **Skip** changes nothing and the case stays open.
- **Read the evidence, not only the recommendation.** “Research suggests” is a suggestion from the automatic research and can be wrong.
- **Not everything can be undone.** Decisions for a whole page cannot be taken back here.

## Working on a case

1. Open the inbox. By default it shows the cases that need a person (“Needs review”).
2. Choose a case on the left. At the top on the right is the question you are asked, for example “Same place or separate businesses?”.
3. Check the evidence and open the sources. If something in the entry is wrong, correct it first with **Edit**.
4. Read the sentence above the buttons. It says what your decision does.
5. Decide. The buttons are named differently depending on the case, such as “Publish personality” or “Accept exception”. Then the next case opens.

With **Review 10** you work through up to ten cases in a row, one at a time. At the end you see what was saved and what was skipped. **Review next** continues with the next cases, **Review skipped** brings back the ones you skipped.

## What you see

Which cases appear depends on your role. Some are for admins only.

| Status in the filter | Meaning |
| --- | --- |
| Needs review | needs a person now |
| Cases ready | is prepared for a decision |
| Cases in research | is still being researched automatically |
| Blocked cases | can only go on once something is repaired or there is new evidence |

With **Filters** you narrow the list by content, issue and type of review, and sort by priority or age. If a case says “overdue”, it has waited longer than intended.

## Cases that need special care

A mistake in these cases can harm people. Always decide them one by one, and only with clear evidence.

- **Merging people.** Two people can have the same name. A wrong merge can out someone. The same name alone is never enough.
- **Publishing people.** The profile becomes public. The description and the link to the community need a source that says exactly that. Open the sources and check.
- **Accessibility.** A wrong claim leaves people in front of a door they cannot get through. A friendly description is not evidence.
- **Safety notes and countries.** A wrong country can make places visible that have to be protected.
- **Tags that point to a protected group.** Only admins see them, and for now they can only be dismissed here, not approved.

## When neither yes nor no is true

Some cases have a third answer. It appears as a line you can open in the case. Only admins can save it.

| Answer | When it fits |
| --- | --- |
| No fixed venue | the place changes, there are several, or it is not known yet |
| Date not confirmed | the organisers have not confirmed the date yet |
| Not a city | the entry is a region, a forest or another area |
| No image rights | we have no permission for the photo |

The question comes back when its basis changes, for example the date or the source.

## Several cases at once

If all cases on a list page ask the same question, **Page actions** appears above them. There you can approve or reject the whole page.

- It only affects the cases on this page, 50 at most. Before saving you see the full list.
- Because of the risk of outing someone or putting them in danger, sensitive cases are excluded.
- **Apply suggestions** takes the research recommendation for each case and starts without asking again. Look at the cases first.

## Undoing a decision

After a decision, **Undo** appears at the top if it can be taken back. It only applies to your last single decision. If the entry has changed since, undoing can be refused.

If the button is missing, correct the entry directly under **Content**.

## When something is wrong

**“This case is already decided”**
Someone else or an automation was faster. You do not have to do anything.

**“This case is no longer pending”**
The case is done, or your role is not allowed to see it.

**“List sync is paused” or “List sync is late”**
The list is not up to date: finished cases may still be there and new ones may be missing. Check the automation at `/admin/automation`. Only admins can pause and resume it.

**“Automatic approval on hold”**
The machine does not decide this case itself. The reason is next to it.

**A button is grey**
Something is still missing, such as a selected entry. The note is directly above the buttons.

## What the machine does itself

The menu with the three dots opens **Automation**. It shows what was decided automatically in the last 24 hours and how many cases are open per category. Look at it regularly. If decisions there look wrong, report it before more are added.

In the same menu you find **Quality** with the checks of single entries, and **Link events to venues** for assigning many events to a place at once.

## Keyboard shortcuts

| Key | Effect |
| --- | --- |
| J / K | next / previous case |
| A / R | approve / reject |
| E | edit the entry |
| S | skip |
| U | undo the last decision |
| ? | show all shortcuts |

A and R act at once, like a click on the button. Read what it does first.
