// Registers RailCo's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method of App.page, the same one the page's own buttons call.
// The runtime validates arguments against inputSchema before execute runs, and asks the
// visitor to confirm every action whose effect is "irreversible".
import { App } from "./js/app.js";
import { RailCoData } from "./js/railco-data.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.searchTrainsAction());
    actions.register(SiteActions.bookTicketAction());
  }

  static dateField(description) {
    return { type: "string", format: "date", description: description };
  }

  static stationField(description) {
    return { type: "string", enum: RailCoData.STATIONS.slice(), description: description };
  }

  static readStateAction() {
    return {
      name: "get_railco_state",
      description: "Read today's date, RailCo's stations, the full daily timetable with fares, the booking limits, the cancellation rule, the last search and the ticket booked in this tab. Changes nothing. Call it before answering about stations, times, fares or rules.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static searchTrainsAction() {
    return {
      name: "search_trains",
      description: "Find RailCo trains between two stations on one date, with departure and arrival times, the fare per passenger and the seats left. Shows the results on the page. Books nothing. Returns ok false with a reason for an unknown station or a date that cannot be booked.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["from", "to", "date"],
        properties: {
          from: SiteActions.stationField("Departure station."),
          to: SiteActions.stationField("Arrival station."),
          date: SiteActions.dateField("Travel date as YYYY-MM-DD."),
        },
      },
      execute: (args) => App.page.searchTrains(args.from, args.to, args.date),
    };
  }

  static bookTicketAction() {
    return {
      name: "book_ticket",
      description: "Book seats on one RailCo train on one date. First ask the visitor for any missing train, date, number of passengers or lead passenger name; never choose them yourself. The browser asks the visitor to confirm with the real total. Nothing is paid online. Returns the booking with its code, or ok false with a reason and nothing booked.",
      // "irreversible" makes the runtime open a confirmation dialog before execute runs.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["trainId", "date", "passengers", "name"],
        properties: {
          trainId: {
            type: "string",
            enum: RailCoData.trainIds(),
            description: "Train id from website_search_trains or website_get_railco_state, such as RC101.",
          },
          date: SiteActions.dateField("Travel date as YYYY-MM-DD."),
          passengers: {
            type: "integer",
            minimum: 1,
            maximum: 9,
            description: "Number of passengers the visitor gave.",
          },
          name: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "Full name of the lead passenger, as the visitor gave it.",
          },
        },
      },
      execute: (args) => App.page.bookTicket(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
