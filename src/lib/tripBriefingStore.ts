// The trip briefing as plain text (components/TripBriefing.tsx writes it), for the AI advisor to send with the trip.
let text = '';
export const setTripBriefing = (s: string) => { text = s; };
export const getTripBriefing = () => text;
