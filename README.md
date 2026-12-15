# sakari-bulk-archive
**Last updated: Dec 14 2026**  
Custom chromium component to allow extra features in Sakari text messaging service.

This is dependent on the current Sakari version and may need to be updated if the website is updated. 

# Install
- Unzip the file.
- In your browser, go to `chrome://extensions` (or click the puzzle piece) and turn on Developer mode in the top right.
- Click "Load unpacked" and click the `sakari-bulk-archive` folder once, and click Select Folder.
- Refresh hub.sakari.io.

# Features:
## v1.0
- Click to select: clicking a contact picture in the inbox list selects that conversation instead of opening it. The row gets an orange outline and the picture becomes an orange checkmark.
- Shift-click: selects every conversation between the last one you clicked and the current one.
- Select all: a box under the search bar selects every conversation loaded in the list. It shows a partial mark when only some are selected.
- Selected count and Clear: shows how many conversations are selected, with a Clear link to deselect them all. Pressing Escape also clears the selection.
- Archive All: an orange button appears once anything is selected. It asks for confirmation once, then archives each selected conversation through Sakari's own archive steps.
- Progress and Stop: shows "Archiving 3 of 12…" while it runs, and the button becomes Stop so you can end it early.
- Results message: reports how many were archived. Any that failed are named and stay selected so you can retry.
- Safety checks: confirms the right conversation is open before archiving it, and never touches the group dropdown or filter button.
## v1.1
- Auto-refresh: checks for new messages every 20 seconds and whenever you return to the tab, without reloading the page. Scroll position, selections and the message you're typing are left alone.
- Open conversation updates: the conversation you have open reloads only when a new message has actually come in for it.
- New-reply count in the tab title: customer replies that arrive while you're on another tab show in the title, like "(2 new) Sakari Hub". It resets when you come back.
- Live indicator: a green dot in the toolbar shows auto-refresh is on. Hover over it to see the last update time, or click it to refresh right away.
