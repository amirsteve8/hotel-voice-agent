# Hotel AI Voice Receptionist (concept)

An AI front desk receptionist for a hotel website, plus a mobile dining app and a staff order board. Guests click a voice button on the site and talk to "Jordan", who answers questions and takes requests for the front desk.

> **Concept project.** This is an independent portfolio demo modeled on the Courtyard Houston Downtown. It is not affiliated with, endorsed by or operated by Marriott International, and it is not in use at the hotel. Hotel details are for demonstration and may be out of date. Marriott and Courtyard are trademarks of their owner.

## What it does

**Voice receptionist**
* Answers questions about check in, parking, pets, dining and accessibility from a fixed knowledge base
* Sorts each call: question, urgent guest problem, booking request, reservation change, group inquiry or guest request
* Collects structured details for staff, such as name, callback number, urgency and a one line summary
* Has guardrails: it never quotes rates, never says a room is booked, never takes card numbers, and says it is a virtual assistant if asked

**Mobile dining and guest requests**
* Menu, bag and checkout for pickup or delivery
* Order status and guest to staff messages

**Staff board**
* Shows incoming orders and requests, with status updates

## Built with

* Node.js server with no npm dependencies
* HTML, CSS and JavaScript
* Retell AI for voice calls, with Claude as the language model

## Run it

Needs Node 18 or newer.

```bash
cp .env.example .env
node server.js
```

Then open http://localhost:3000. The staff board is at `/staff`.

The dining app works without any keys. To turn on voice, add your own `RETELL_API_KEY` to `.env` and run `node voice/build-agent.mjs`, which creates the agent in your Retell account and saves its ID. Restart the server after.

## Project layout

| Path | Purpose |
| --- | --- |
| `server.js` | API and static file server |
| `voice/agent-prompt.md` | Receptionist instructions, call flow and knowledge base |
| `voice/build-agent.mjs` | Creates and publishes the voice agent |
| `public/` | Hotel page, dining app, staff board and setup page |

## Limits

* Runs locally as a demo. The staff board has no login and prices come from the browser, so both need fixing before any real use.
* The agent cannot check availability, book rooms or transfer calls.
* Orders are saved to a local JSON file.

## Credit

The receptionist prompt was developed from a workshop build template (Building AI Agents, Forma Labs case study).
