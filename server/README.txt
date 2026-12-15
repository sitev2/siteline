SITELINE GAME SERVER — WINDOWS SETUP
====================================

(On ZimaOS? Use ZIMAOS.txt instead: it's a ready-made app.)
(On Ubuntu Linux? Use LINUX.txt instead: one script sets it all up,
including starting on boot and nightly updates.)

This setup updates itself: start.bat checks GitHub for a newer game when it
starts and every 30 minutes, and installs it when nobody is playing. If you
already run the server from a downloaded ZIP, see "SWITCH ON AUTOMATIC UPDATES"
below (once, about 5 minutes).

This folder is the game server. It runs on your Windows PC and hosts every
online match. It uses the game files one folder up (server.js, maps.js, ...),
so keep the whole repository together — don't copy this folder on its own. Your website stays on GitHub Pages; players' browsers connect
to this server to play. Tailscale Funnel gives it a secure public address
without changing your router settings.


1. INSTALL NODE.JS (once)
   - Go to https://nodejs.org/ and install the "LTS" version (accept the defaults).

2. GET THE FILES
   - On https://github.com/sitev2/siteline click the green "Code" button ->
     "Download ZIP". Unzip it somewhere permanent, e.g. C:\siteline
     (not in Downloads, so it doesn't get cleaned up).

3. START THE SERVER
   - Open the "server" folder and double-click start.bat. The first time, it
     installs one small library (needs internet). Then a black window says
     "SITELINE server listening on port 8787".
   - Leave that window open. Closing it stops the server. The window also
     shows the automatic updates ("the game files are up to date" or
     "downloading the newest game files").
   - Check it: open http://localhost:8787 in a browser on this PC.
     You should see "SITELINE server is running."

4. INSTALL TAILSCALE (once)
   - Download Tailscale for Windows from https://tailscale.com/download and sign in.

5. GIVE THE SERVER A PUBLIC SECURE ADDRESS (once)
   - Open Command Prompt (Start menu -> type "cmd" -> Enter) and run:

         tailscale funnel --bg 8787

   - If it prints a link asking you to enable HTTPS or Funnel, open the link,
     approve it, then run the same command again.
   - It prints your address, something like:
         https://gamebox.tail1234.ts.net
   - "--bg" keeps it running in the background, even after a restart.
   - To see the address again later:   tailscale funnel status
   - To turn it off:                    tailscale funnel --bg 8787 off

6. CHECK IT FROM OUTSIDE YOUR HOUSE
   - On your phone, turn Wi-Fi OFF (use mobile data) and open your
     https://....ts.net address. You should see "SITELINE server is running."

7. CONNECT THE GAME TO IT
   - Take your address and change https:// to wss://
         https://gamebox.tail1234.ts.net  ->  wss://gamebox.tail1234.ts.net
   - Try it first without changing anything:
         https://sitev2.github.io/siteline/?server=wss://gamebox.tail1234.ts.net
   - When it works, open config.js (in your website files) and set:
         serverUrl: params.get('server') || 'wss://gamebox.tail1234.ts.net',
     then upload config.js to GitHub and commit. From then on every online
     game goes through your server.


KEEP IT RUNNING
---------------
- Start with Windows: press Win+R, type  shell:startup  and press Enter.
  Right-click in that folder -> New -> Shortcut -> pick start.bat.
  (It starts when you sign in to Windows.)
- Stop the PC from sleeping: Settings -> System -> Power -> Screen and sleep
  -> set "When plugged in, put my device to sleep after" to Never.
- start.bat restarts the server automatically if it ever crashes, and after
  each automatic update.

GOOD TO KNOW
------------
- Only the game server (port 8787) is shared to the internet — not the rest
  of your PC or network.
- If the server or PC is off, nobody can play online. Practice range still works.
- One server handles many rooms at once (2v2, up to 4 players per room).
  Change limits with environment variables:  set MAX_ROOMS=50
  (put that line in a file called my-settings.bat in this folder, see below)
- Game updates install by themselves (next section). You never need to
  download the ZIP again after the one-time switch-over.


AUTOMATIC UPDATES
-----------------
- When start.bat starts, and then every 30 minutes, it asks GitHub whether the
  "main" version of https://github.com/sitev2/siteline is newer than what is on
  this PC. It never looks at anything else: only that one repository, only the
  main branch.
- If there is a newer version it downloads it in the background while the
  server keeps running. Nobody is kicked out. It then WAITS until the server
  has no rooms and no players (it looks at http://localhost:8787 for
  "Rooms: 0" and "Players online: 0"). Only then it stops the server, copies
  the new files over the old ones and starts the server again. This takes a
  few seconds.
- When start.bat itself is started (for example after a restart of the PC) it
  updates straight away, before the server opens, so there is nothing to wait for.
- If the PC is offline or GitHub can't be reached, it just carries on with the
  files it has and tries again 30 minutes later.
- What happened is written on the screen and in the file  update.log  in the
  server folder (the last few hundred lines). The installed version is in
  installed-version.txt (a long code: GitHub's number for that version).
- To update right now: close the server window and double-click start.bat
  again. To switch automatic updates OFF: make an empty text file called
  auto-update-off.txt in the server folder (next to start.bat). Delete it to
  switch them on again.
- The update replaces the game files with GitHub's (config.js too) and never
  deletes anything. Don't edit the game files by hand; they get replaced. If you
  need settings such as  set MAX_ROOMS=50  put them in a file called
  my-settings.bat in the server folder (one setting per line). start.bat reads
  it, and updates never touch it. (Don't write them into start.bat itself: it
  is replaced by updates.)
- The Windows setup does not need Git. (Don't use this on the Linux or ZimaOS
  setups: those update themselves already in their own way.)


SWITCH ON AUTOMATIC UPDATES (you already run the server from a ZIP)
------------------------------------------------------------------
Do this once. It is the same as one more manual update; afterwards you never
do it again. Your Tailscale address, the Startup shortcut and everything else
stay exactly as they are.

1. Pick a quiet moment. Open http://localhost:8787 in a browser on the PC.
   If it says "Players online: 0", nobody will be disturbed.
2. Close the black SITELINE server window (click the X). The server stops.
3. Go to https://github.com/sitev2/siteline, click the green "Code" button ->
   "Download ZIP". Open the downloaded ZIP and open the folder inside it until
   you can see index.html, server.js and a folder called "server".
4. Press Ctrl + A (select everything), then Ctrl + C (copy).
5. Open the folder where your server lives now (the one that contains the
   "server" folder with start.bat, e.g. C:\siteline). Press Ctrl + V (paste).
   When Windows asks, click "Replace the files in the destination".
6. Open the "server" folder in there and double-click start.bat.
   - The first time, the window says "downloading the newest game files", then
     "installed version ..." and "updated: restarting with the new files"
     (it fetches the newest version once, so it knows where it stands).
     After about 5 seconds the server starts by itself.
   - You should end up with "the game files are up to date" and
     "SITELINE server listening on port 8787". That's it: automatic updates are on.
7. If you start the server through a shortcut in the Startup folder
   (shell:startup), nothing to change: it points to the same start.bat.
8. Check it works: open http://localhost:8787 (it should say "SITELINE server
   is running."). Later, look at update.log in the server folder: it shows each check.

If the window says it "couldn't check for updates", check that the PC is
online; the server itself still runs meanwhile.
