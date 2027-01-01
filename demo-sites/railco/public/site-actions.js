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
    actions.register(SiteActions.requestLockAction());
    actions.register(SiteActions.bookTicketAction());
    actions.register(SiteActions.cancelBookingAction());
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

  static requestLockAction() {
    return {
      name: "request_booking_lock",
      description: "Ask the visitor to confirm their booking limits: route, date, most passengers and most they will pay in total. The browser shows them the limits; if they agree, their Revoka wallet signs a Revoka Lock. Call it before any booking, with only values the visitor gave. Returns lockId, which website_book_ticket needs.",
      // Irreversible here means: the visitor must confirm in a dialog before it runs.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["from", "to", "date", "maxPassengers", "maxPriceEuros"],
        properties: {
          from: SiteActions.stationField("Departure station."),
          to: SiteActions.stationField("Arrival station."),
          date: SiteActions.dateField("Travel date as YYYY-MM-DD."),
          maxPassengers: { type: "integer", minimum: 1, maximum: 4, description: "Most passengers the visitor wants to book." },
          maxPriceEuros: { type: "number", minimum: 1, description: "Most the visitor will pay in total, in euros. Ask them; never guess." },
        },
      },
      execute: (args) => App.page.requestBookingLock(args),
    };
  }

  static bookTicketAction() {
    return {
      name: "book_ticket",
      description: "Book seats on one RailCo train on one date, inside the visitor's Revoka Lock (lockId). First ask the visitor for any missing train, date, number of passengers or lead passenger name; never choose them yourself. The browser asks the visitor to confirm with the real total. Nothing is paid online. Returns the booking with its code, or ok false with a reason and nothing booked.",
      // "irreversible" makes the runtime open a confirmation dialog before execute runs.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["lockId", "trainId", "date", "passengers", "name"],
        properties: {
          lockId: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            description: "The lockId from website_request_booking_lock. Without a valid Revoka Lock the site books nothing.",
          },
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
          revokaCode: { type: "string", minLength: 17, maxLength: 17, description: "Code of the visitor's shared Revoka spending limit, such as RV-7K2Q-M4XD-9TBA. Give it whenever the visitor has one; leave it out otherwise." },
        },
      },
      execute: (args) => App.page.agentBookTicket(args),
    };
  }
}

SiteActions.cancelBookingAction = function cancelBookingAction() {
  return {
    name: "cancel_booking",
    description: "Undo a RailCo booking with its Revoka Bond (bondId from website_get_railco_state's bonds or from website_book_ticket's result). The browser shows the visitor the booking and the refund and asks them to confirm. Returns the cancelled booking code, the refund and RailCo's signed closure certificate, or ok false with a reason and nothing cancelled.",
    // Undo changes a booking, so the visitor must confirm it like a booking.
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["bondId"],
      properties: {
        bondId: { type: "string", minLength: 1, maxLength: 64, description: "The Revoka Bond id of the booking to undo." },
      },
    },
    execute: (args) => App.page.cancelBooking(args),
  };
};

export const registerActions = SiteActions.registerActions;
