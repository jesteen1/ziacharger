# EV Charging Station Finder Agent
**Zoho Developer Community Hackathon 2026 (Zohotshot)**

---

## 1. Hackathon Quick Facts

| Item | Details |
|---|---|
| Registration | Dec 10 - Jan 3 (or until spots fill) |
| Development + Submission | Jan 4 - Jan 31 |
| Evaluation / Results | Feb 1 onwards |
| Team size | Solo or up to 3 members |
| Entry fee | Free |
| Submissions allowed | 1 per person/team |
| Dev environment | Only the Zoho One test account given on Jan 4 |
| Prizes | $1000 + merch (top 3 overall), merch for top 2 in each category |
| Main page | https://community.zoho.com/developer/hackathon/2026/ |

**Important rules**
- Build only in the provided Zoho One test account.
- Projects made for other contests are not allowed.
- Third-party integrations are allowed.
- Access to the test account ends after the deadline, so copy your work beforehand.

---

## 2. Category

**Primary: Zia Agents (new)**
Can be combined with: Creator, Cliq, Catalyst, IoT, CRM.

---

## 3. Problem Statement

Electric car drivers waste time and battery driving to charging stations that are broken, offline or occupied. There is no reliable, live way to know whether a nearby station is actually working before arriving.

**Daily users**
- EV drivers (find a working charger nearby)
- Charging station operators (get fault alerts and repair tickets quickly)

---

## 4. Solution Overview

An AI agent (Zia Agent) that helps drivers find **nearby, currently working** charging stations that match their car's connector, and automatically reroutes them if a station fails. Faults raise alerts and tickets for the station operator.

**What makes it different**
- Live reliability check, not just a map of locations
- Automatic rerouting when a station is faulty
- Automatic operator fault tickets
- Driver reports add a second source of truth

---

## 5. How Station Status Is Known

1. **Control page (demo):** a web page where you set each station's status (Available, Charging, Faulty, Offline). The agent reads this live.
2. **IoT heartbeat (optional):** simulated chargers send status to Zoho IoT. No signal for X minutes means Offline.
3. **Driver reports:** drivers mark "Worked" or "Not working". Several recent negative reports flag the station.
4. **Future/real world:** real chargers connect through APIs or OCPP; public data sources (e.g. Open Charge Map) can supply location data. Check their terms.

> **Note for submission:** station data in the demo is simulated. The design is built to connect to real chargers later. State this clearly in the description and demo.

---

## 6. Agent Flow

1. Driver shares location and car connector type (CCS2, Type 2, CHAdeMO, etc.).
2. Agent queries stations that are **working and free** near the driver.
3. Agent replies with distance, price, power (kW), connector match and a map link.
4. If the driver reports the station is faulty (or status changes), agent suggests the next best station.
5. Fault report creates a ticket or Cliq alert for the operator.
6. Complex or unresolved cases are handed to a human.

---

## 7. Zoho Stack

| Product | Role |
|---|---|
| Zia Agents | Driver-facing assistant |
| Creator | Stations, reports and tickets database + station control page |
| Catalyst | "Nearest working station" logic, heartbeat timeout |
| IoT (optional) | Simulated live charger status |
| Cliq / Desk | Operator fault alerts and repair tickets |
| CRM (optional) | Driver and operator records |

---

## 8. Data Model (Creator)

**Stations**
- Station ID, Name, Operator
- Latitude, Longitude, Address
- Connector types, Power (kW), Price per kWh
- Status (Available / Charging / Faulty / Offline)
- Last updated / last heartbeat

**Drivers**
- Name, Email, Phone
- Vehicle model, Connector type

**Reports**
- Station (lookup), Driver (lookup)
- Worked? (Yes/No), Comment, Photo (optional), Time

**Tickets**
- Station (lookup), Issue description
- Source (Auto / Driver report)
- Assigned technician, Status (Open / In progress / Resolved)

---

## 9. Key Logic (Deluge / Catalyst functions)

- **findNearestWorkingStation(lat, long, connector):** filters stations by status and connector, sorts by distance, returns the top results.
- **updateStationStatus(stationId, status):** used by the control page; stamps last updated time.
- **checkHeartbeat():** scheduled function marking stations Offline if no signal for X minutes.
- **createFaultTicket(stationId, source):** triggered when status becomes Faulty or reports exceed a threshold.
- **notifyOperator(stationId):** posts to Cliq or creates a Desk ticket.

---

## 10. Station Control Page (Demo Tool)

A simple Creator page listing all stations with a status dropdown or buttons. Changing a status:
1. Updates the Stations record.
2. Triggers a workflow that alerts the operator if the status is Faulty.
3. Immediately affects the agent's next answer.

---

## 11. Demo Script (2-3 minutes)

1. State the problem in one sentence.
2. Driver asks the agent for the nearest charger. Agent suggests Station A.
3. On the control page, switch Station A to **Faulty**.
4. Driver asks again. Agent suggests Station B and explains why.
5. Show the operator alert in Cliq and the auto-created ticket.
6. Show a driver report ("Not working") affecting a station.
7. Close with impact: fewer wasted trips, faster repairs. Mention real-charger path (OCPP/APIs).

---

## 12. Judging Checklist

- [ ] **Problem statement and use case:** clear, real-world
- [ ] **Solution scope:** end-to-end flow works
- [ ] **Compulsory sample data:** about 10 stations with mixed statuses, 5 drivers, sample reports and tickets
- [ ] **Presentation and recorded demo:** clear, short, shows rerouting
- [ ] **Product flow diagram:** agent, Creator, Catalyst, Cliq/Desk, status sources
- [ ] **UI/UX:** clean control page and clear agent replies
- [ ] **Innovation and creativity:** live reliability check plus auto tickets
- [ ] **Originality:** built fresh during the hackathon, not submitted elsewhere
- [ ] **Rate of completion:** working MVP

---

## 13. Timeline

**Dec 17 - Jan 3 (preparation)**
- Finalize idea and data model on paper
- Study Zia Agents, Creator, Deluge and Cliq basics
- Prepare sample data list and 10 sample driver conversations
- Draft the flow diagram

**Jan 4 - Jan 10:** Creator app, forms and sample data
**Jan 11 - Jan 17:** Control page, Catalyst/Deluge logic
**Jan 18 - Jan 24:** Zia Agent setup, tools and conversations
**Jan 25 - Jan 28:** Alerts, tickets, testing, fixes
**Jan 29 - Jan 31:** Record demo, finalize docs, **submit early**, back up work

---

## 14. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Idea looks like existing EV apps | Emphasize live status check, auto rerouting and operator tickets |
| WhatsApp channel setup issues | Use web chat as the main channel; WhatsApp only as a bonus |
| Real charger data unavailable | Use simulated stations and explain the real-world path |
| Running out of time | Build the core flow first, polish later |
| Losing work after deadline | Export/copy work before access ends |

---

## 15. Useful Links

- Hackathon page: https://community.zoho.com/developer/hackathon/2026/
- Terms: https://community.zoho.com/developer/hackathon/2026/terms.html
- Zia Agents resources: https://www.zoho.com/agents/resources/
- Contact: zdc@zohocorp.com
