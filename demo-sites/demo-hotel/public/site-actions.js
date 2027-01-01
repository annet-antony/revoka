// Registers Lumenlake Hotel's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method of App.page, the same one the page's own buttons call.
// The runtime validates arguments against inputSchema before execute runs, and asks the
// visitor to confirm every action whose effect is "irreversible".
import { App } from "./js/app.js";
import { HotelData } from "./js/hotel-data.js";

const date = (description) => ({ type: "string", format: "date", description });
const nights = (description) => ({ type: "integer", minimum: 1, maximum: HotelData.MAX_NIGHTS, description });

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_hotel_state",
      description: "Read today's date, Lumenlake Hotel's room types with prices per night, check-in and check-out times, limits, the cancellation rule, the last search, the booking made in this tab and its Revoka Bonds. Changes nothing. Call it before answering about rooms, prices or rules.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
    actions.register({
      name: "search_rooms",
      description: "Find free rooms at Lumenlake Hotel for a check-in date, a number of nights and guests, with the price per night and the total. Shows the results on the page. Books nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "nights", "guests"],
        properties: {
          checkIn: date("Check-in date as YYYY-MM-DD."),
          nights: nights("Number of nights."),
          guests: { type: "integer", minimum: 1, maximum: 4, description: "Number of guests." },
        },
      },
      execute: (args) => App.page.searchRooms(args.checkIn, args.nights, args.guests),
    });
    actions.register({
      name: "request_booking_lock",
      description: "Ask the visitor to confirm their booking limits: check-in date, most nights and most they will pay in total. If they agree, their Revoka wallet signs a Revoka Lock. Call it before any booking, with only values the visitor gave. Returns lockId, which website_book_room needs.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "maxNights", "maxPriceEuros"],
        properties: {
          checkIn: date("Check-in date as YYYY-MM-DD."),
          maxNights: nights("Most nights the visitor wants to book."),
          maxPriceEuros: { type: "number", minimum: 1, description: "Most the visitor will pay in total, in euros. Ask them; never guess." },
        },
      },
      execute: (args) => App.page.requestBookingLock(args),
    });
    actions.register({
      name: "book_room",
      description: "Book one room at Lumenlake Hotel inside the visitor's Revoka Lock (lockId). First ask the visitor for any missing room type, check-in date, nights, guests or main guest's name; never choose them yourself. The browser asks the visitor to confirm with the real total. Returns the booking with its code and Revoka Bond, or ok false with a reason and nothing booked.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["lockId", "roomId", "checkIn", "nights", "guests", "name"],
        properties: {
          lockId: { type: "string", minLength: 1, maxLength: 64, description: "The lockId from website_request_booking_lock." },
          roomId: { type: "string", enum: HotelData.roomIds(), description: "Room type id: STD, LAKE or FAM." },
          checkIn: date("Check-in date as YYYY-MM-DD."),
          nights: nights("Number of nights the visitor gave."),
          guests: { type: "integer", minimum: 1, maximum: 4, description: "Number of guests the visitor gave." },
          name: { type: "string", minLength: 1, maxLength: 80, description: "Full name of the main guest, as the visitor gave it." },
          revokaCode: { type: "string", minLength: 17, maxLength: 17, description: "Code of the visitor's shared Revoka spending limit, such as RV-7K2Q-M4XD-9TBA. Give it whenever the visitor has one; leave it out otherwise." },
        },
      },
      execute: (args) => App.page.agentBookRoom(args),
    });
    actions.register({
      name: "cancel_booking",
      description: "Undo a Lumenlake booking with its Revoka Bond (bondId from website_get_hotel_state's bonds or from website_book_room's result). The browser shows the visitor the booking and the refund and asks them to confirm. Returns the refund and Lumenlake's signed closure certificate, or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["bondId"],
        properties: { bondId: { type: "string", minLength: 1, maxLength: 64, description: "The Revoka Bond id of the booking to undo." } },
      },
      execute: (args) => App.page.cancelBooking(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
