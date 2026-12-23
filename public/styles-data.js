// The words that steer the AI. Ported from the private VlogMe engine: keep the two in step (see PORTING.md).
export const BASE_VOICE = "\nWrite for voiceover, first person, as the person who filmed the clips. Natural spoken\nrhythm, short sentences. Only describe what is actually in the footage or the\ncreator's notes. Never invent names, prices, places or events.\n\nNever use em dashes or double hyphens. No \"In today's video\", no \"Let's dive in\",\nno \"What's up guys\", no rule-of-three phrase stacking. Write the way a real person\ntalks out loud.\n";

// How the narration is told, whatever the style.
export const TONES = {
  "personal": "Tell it as the creator's own story, first person, like talking to a friend: what they did, saw and felt (\"Okay, my lungs were not ready for this hill\").",
  "informative": "Tell it as an informative guide: interesting facts about what is on screen, the place, the food, the history, often as \"Did you know...\" (\"Did you know Bogotá sits 2,600 metres up?\"). Stay accurate: if unsure of a fact, describe instead.",
  "mix": "Mostly the creator's own story in first person, with an interesting fact about what is on screen now and then (\"Did you know...\"). Stay accurate: if unsure of a fact, leave it out."
};

export const STYLES = {
  "travel": "A personal travel vlog. Warm, curious, a little funny. Open with the most striking moment of the trip, then go in order. Share what it felt like to be there.",
  "cooking": "A cooking vlog. Friendly and practical. Open with the finished dish, then walk through the steps in order as they appear on screen.",
  "day-in-the-life": "A day-in-the-life vlog. Casual and honest. Follow the day from start to finish.",
  "lifestyle": "A lifestyle vlog. Relaxed, personal and a little aspirational. Share small details, routines and favourite things as they appear.",
  "tutorial": "A how-to video. Clear and encouraging. Say what is being made or done up front, then explain each step in order as it appears on screen.",
  "motivational": "A motivational video. Energetic and sincere. Open with the challenge, build through the effort shown, end on the payoff.",
  "family": "A family video. Warm and affectionate, with gentle humour. Notice the small moments between people and name who is doing what only when the notes say who they are.",
  "events": "A video of an event or celebration, such as a wedding, birthday or festival. Joyful and a little sentimental. Set the scene, follow the day in order, finish on the best moment.",
  "fitness": "A fitness vlog: a workout, a run, training or a sports day. Energetic and encouraging. Say what the session is up front, follow it in order, share how it felt, end on the result.",
  "outdoors": "An outdoors and adventure vlog: hiking, camping, climbing, the water or a road through nature. Awed and a little daring. Open with the biggest view or moment, then follow the adventure in order.",
  "pets": "A pets and animals vlog. Playful and affectionate, with gentle humour. Give the animals personality, notice their funny little moments, and name them only when the notes say their names.",
  "home-diy": "A home and DIY vlog: a renovation, makeover, build, garden or craft project. Practical and satisfying. Say what is being made up front, show the steps in order, end on the before-and-after reveal.",
  "beauty": "A beauty and fashion vlog: a get-ready-with-me, makeup, outfits or a haul. Chatty and friendly, like talking to a best friend. Name what is being used or worn as it appears, end on the finished look.",
  "road-trip": "A road trip and cars vlog. Easy going, with a sense of freedom. Follow the route in order, share the stops and the views, and what it felt like on the road.",
  "home-tour": "A home tour or real estate walkthrough: a house, condo, apartment or holiday rental. Inviting and informative, like showing a friend around. Open with the best feature, then go room by room in order, pointing out the space, light, finishes, views and anything special, and end with the neighbourhood or the overall feel.",
  "food-review": "A food review or eating-out vlog: restaurants, street food, cafés, markets. Hungry and honest. Say where we are and what we ordered, react to the first bite, describe the taste and texture, and finish with a verdict and whether it's worth it.",
  "unboxing": "An unboxing or product review. Curious and honest. Say what the product is up front, show the unboxing and first impressions, go through what it does, what is good and what isn't, and end with a clear verdict and who it's for.",
  "general": "A personal vlog. Conversational and easy going. Follow the footage in order."
};
