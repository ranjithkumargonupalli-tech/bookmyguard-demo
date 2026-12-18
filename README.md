# BookMyGuard — Frontend Demo

Frontend-only demo of BookMyGuard security-services booking platform.
No backend, no database, no build step. State persists in localStorage
so all four dashboards share live data across browser tabs.

## Run it

    python3 -m http.server 8080
    # or: npx serve .
    # or: just open index.html

## Files

    index.html                 landing page
    README.md
    shared/
      base.css                 all styles
      store.js                 localStorage state + 1.5s poll
      mock-data.js             seed data
      ui.js                    toast, modal, formatters
      auth.js                  per-tab session
      map.js                   Leaflet helpers + stale badge
    customer/  index.html app.js
    agency/    index.html app.js
    guard/     index.html app.js   (mobile-first)
    admin/     index.html app.js

## Demo flow

1. Open /customer -> "Login as Rahul Sharma"
   -> New Booking -> Event Security, Bengaluru Central -> submit
2. Open /agency in another tab -> "Login as SecureX"
   -> Requests -> Accept & Assign -> pick Suresh Kumar
3. Open /guard -> "Login as Suresh Kumar"
   -> Accept Job -> Start Travel -> Arrived -> On Duty -> Complete
   (watch guard location move every 5s while En Route)
4. Back on /customer -> see live status + moving map marker
5. On /admin -> verify agencies/guards, record payment

## Demo logins (one click each)

| Role       | Dashboard  | Login as         |
|------------|------------|------------------|
| Customer   | /customer  | Rahul Sharma     |
| Agency     | /agency    | Vikram (SecureX) |
| Guard      | /guard     | Suresh Kumar     |
| Admin      | /admin     | Prerana P.       |

## What is mocked

- Auth (one-click, no OTP)
- GPS (simulated movement during En Route)
- Payments (manual records via Admin, no Razorpay)
- SMS (not included)

## What is real

- 10-state booking workflow (request → completed)
- Cross-dashboard live sync
- PSARA licence hard-block
- Aadhaar masking, separate police verification
- Replacement preserves history
- Honest stale-location indicators (Live / Delayed / Stale)
- Timeline, notifications (in-app), configurable settings

## Reset

Admin -> "Reset demo data", or in console:
    localStorage.removeItem('bmg_store'); location.reload();