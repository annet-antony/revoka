// The reads RailCo shares with other agent sites, through its action bridge.
//
// They run in a hidden frame on this site, so they use RailCo's data module only and never
// the page. Each has the SAME NAME as the page's own action: a caller's runtime gives
// RailCo's agents only the shared actions that are in agent-manifest.json's agentTools and
// in the agent's own tools. Booking is not shared: it stays on RailCo's own page.
import { RailCoData } from "../js/railco-data.js";

class BridgeActions {
  /** The timetable and fares are public, so any agent site may read them. */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_railco_state",
      description: "Read today's date, RailCo's stations, the full daily timetable with fares per passenger, booking limits and the cancellation rule. Changes nothing. Booking is done on RailCo's own site, at bookAt.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: BridgeActions.readState,
    });
    actions.register({
      name: "search_trains",
      description: "Find RailCo trains between two stations on one date, with times, the fare per passenger and the seats left. Books nothing. Returns ok false with a reason for an unknown station or a date that cannot be booked.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["from", "to", "date"],
        properties: {
          from: { type: "string", enum: RailCoData.STATIONS.slice(), description: "Departure station." },
          to: { type: "string", enum: RailCoData.STATIONS.slice(), description: "Arrival station." },
          date: { type: "string", format: "date", description: "Travel date as YYYY-MM-DD." },
        },
      },
      execute: (args) => ({ ...RailCoData.searchTrains(args.from, args.to, args.date), bookAt: BridgeActions.bookAt() }),
    });
  }

  static bookAt() {
    return new URL("../index.html", import.meta.url).href;
  }

  static readState() {
    return {
      ok: true,
      company: "RailCo (fictional demo company)",
      today: RailCoData.today(),
      stations: RailCoData.STATIONS.slice(),
      trains: RailCoData.TRAINS.map((t) => ({ ...t, price: RailCoData.euros(t.priceCents) })),
      maxPassengers: RailCoData.MAX_PASSENGERS,
      maxDaysAhead: RailCoData.MAX_DAYS_AHEAD,
      cancellationRule: RailCoData.CANCELLATION_RULE,
      bookAt: BridgeActions.bookAt(),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
