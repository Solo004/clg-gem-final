import { GoogleGenAI } from '@google/genai';
import type { DisruptionIntent, Faculty, ParsedDisruption, Room, TimetableEntry } from '../src/types';
import { fallbackParseDisruption, formatRangeShort } from './schedulingEngine';

const MODEL_NAME = 'gemini-helium';

let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

const DISRUPTION_SCHEMA = {
  type: 'object',
  properties: {
    intent: {
      type: 'string',
      enum: ['unavailability', 'availability', 'reschedule', 'no_disruption'],
      description:
        'Use "unavailability" for leaves/absences/outages/broken equipment/late/meetings. Use "availability" when a resource is reported AVAILABLE, back from leave, free, fixed, or working again. Use "reschedule" when the coordinator directly asks to move, shift, swap, or reassign a specific class/subject. Use "no_disruption" for greetings or confirmations that nothing needs changing.',
    },
    resource: {
      type: 'string',
      description:
        'Exact faculty surname (e.g. Patil, Kulkarni, Joshi, Deshmukh) or room/lab name (e.g. Room 301, Room 302, Room 303, Lab 1, Lab 2). Empty string if not applicable or ambiguous.',
    },
    resourceType: {
      type: 'string',
      enum: ['faculty', 'room', 'lab'],
      description: 'Type of affected resource.',
    },
    unavailableFrom: {
      type: 'string',
      description:
        'Start time in 24-hour HH:MM format (e.g. 10:00, 11:00, 12:00) or "start_of_day". Note college hours are 10:00 to 13:00 so "1" means "13:00".',
    },
    unavailableUntil: {
      type: 'string',
      description:
        'End time in 24-hour HH:MM format (e.g. 11:00, 12:00, 13:00) or "end_of_day".',
    },
    reason: {
      type: 'string',
      description:
        'Short reason such as Leave, Unavailable, Lab equipment outage, Room maintenance, Official duty, Available / Restored, Manual reschedule request.',
    },
    affectedClasses: {
      type: 'array',
      items: { type: 'string' },
      description: 'Leave empty unless user explicitly named specific classes.',
    },
    targetClass: {
      type: 'string',
      description: 'For intent="reschedule": class name such as SY-A or SY-B if mentioned.',
    },
    targetSubject: {
      type: 'string',
      description: 'For intent="reschedule": subject name such as DSA, DBMS Lab, or Maths if mentioned.',
    },
    targetFaculty: {
      type: 'string',
      description: 'For intent="reschedule": requested replacement faculty surname if mentioned.',
    },
    targetRoom: {
      type: 'string',
      description: 'For intent="reschedule": requested target room/lab name if mentioned (e.g. Room 303, Lab 1).',
    },
    targetStartTime: {
      type: 'string',
      description: 'For intent="reschedule": requested new start time in HH:MM (e.g. 12:00).',
    },
    targetEndTime: {
      type: 'string',
      description: 'For intent="reschedule": requested new end time in HH:MM (e.g. 13:00).',
    },
    needsClarification: {
      type: 'boolean',
      description:
        'True ONLY when the message genuinely cannot be interpreted (missing faculty/room/class name). Do NOT set true for positive availability messages like "Patil sir is available today" or "Lab 2 is fixed" or direct reschedule requests.',
    },
    clarificationQuestion: {
      type: 'string',
      description:
        'A concise question asking the coordinator to clarify missing/ambiguous info when needsClarification is true.',
    },
    clarificationOptions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Up to 3 helpful clickable example clarifications when needsClarification is true.',
    },
  },
  required: [
    'intent',
    'resource',
    'resourceType',
    'unavailableFrom',
    'unavailableUntil',
    'reason',
    'affectedClasses',
    'needsClarification',
  ],
};

export interface ParseResult {
  parsed: ParsedDisruption;
  parserSource: 'gemini' | 'fallback';
  parserModel: string;
  fallbackNotice: string | null;
}

export async function parseDisruptionMessage(params: {
  message: string;
  faculty: Faculty[];
  rooms: Room[];
  timetable: TimetableEntry[];
}): Promise<ParseResult> {
  const { message, faculty, rooms, timetable } = params;
  const trimmed = message.trim();

  if (/^no disruption( needed)?\.?$/i.test(trimmed)) {
    return {
      parsed: {
        intent: 'no_disruption',
        resource: '',
        resourceType: 'faculty',
        unavailableFrom: '10:00',
        unavailableUntil: '13:00',
        reason: 'No disruption needed',
        affectedClasses: [],
        needsClarification: false,
      },
      parserSource: 'fallback',
      parserModel: 'Direct confirmation',
      fallbackNotice: null,
    };
  }

  const ai = getAiClient();

  if (!ai) {
    return {
      parsed: fallbackParseDisruption(trimmed, faculty, rooms, timetable),
      parserSource: 'fallback',
      parserModel: 'Deterministic fallback parser',
      fallbackNotice:
        'Gemini API key is not configured on the server. Using the built-in fallback parser instead of an AI model call.',
    };
  }

  const facultyList = faculty.map((f) => `${f.name} (${f.displayName})`).join(', ');
  const roomList = rooms.map((r) => `${r.name} [${r.type}]`).join(', ');
  const scheduleSummary = timetable
    .map(
      (t) =>
        `${formatRangeShort(t.startTime, t.endTime)}: ${t.className} ${t.subjectName} — ${t.facultyName} in ${t.roomName}`,
    )
    .join('\n');

  const systemInstruction = `You are a college timetable understanding engine for ClassRescue.
Your job is to understand natural-language messages from a timetable coordinator and convert them into structured JSON.
Do NOT invent resources not in the Directory. Do NOT fabricate availability.

Directory:
- Faculty: ${facultyList}
- Rooms & Labs: ${roomList}
- Operating hours: 10:00 to 13:00 (10 AM to 1 PM). In this context, "1" means "13:00"; "after 11" / "post 11" / "from 11 AM" means unavailableFrom="11:00", unavailableUntil="end_of_day"; "today" / "all day" means unavailableFrom="start_of_day", unavailableUntil="end_of_day".

Current Timetable:
${scheduleSummary}

Intent Classification Rules:
1. intent="unavailability": Any report that a faculty, room, or lab CANNOT be used (on leave, absent, sick, late, busy, meeting, emergency, not working, down, crashed, broken, power cut, projector issue, maintenance, unavailable).
   - "Patil sir is on leave after 11" -> intent="unavailability", resource="Patil", resourceType="faculty", unavailableFrom="11:00", unavailableUntil="end_of_day", reason="Leave", needsClarification=false.
   - "Lab 2 computers are down today" -> intent="unavailability", resource="Lab 2", resourceType="lab", unavailableFrom="start_of_day", unavailableUntil="end_of_day", reason="Lab equipment outage", needsClarification=false.
2. intent="availability": Any report that a faculty, room, or lab IS available, free, back from leave, working again, repaired, reopened, or fixed!
   - "patil sir is available today" -> intent="availability", resource="Patil", resourceType="faculty", unavailableFrom="start_of_day", unavailableUntil="end_of_day", reason="Available", needsClarification=false.
   - "Lab 2 is working again" -> intent="availability", resource="Lab 2", resourceType="lab", unavailableFrom="start_of_day", unavailableUntil="end_of_day", reason="Restored / Operational", needsClarification=false.
   - "Deshmukh sir is free from 10 to 11" -> intent="availability", resource="Deshmukh", resourceType="faculty", unavailableFrom="10:00", unavailableUntil="11:00", reason="Free window", needsClarification=false.
3. intent="reschedule": Direct request to move, shift, swap, or reassign a class/subject.
   - "Move SY-B DSA to Room 303" -> intent="reschedule", resource="Room 303", resourceType="room", targetClass="SY-B", targetSubject="DSA", targetRoom="Room 303", needsClarification=false.
   - "Shift DBMS Lab to Lab 1 from 12 to 1" -> intent="reschedule", resource="Lab 1", resourceType="lab", targetClass="SY-A", targetSubject="DBMS Lab", targetRoom="Lab 1", targetStartTime="12:00", targetEndTime="13:00", needsClarification=false.
   - "Assign Joshi sir to SY-B DSA" -> intent="reschedule", resource="Joshi", resourceType="faculty", targetClass="SY-B", targetSubject="DSA", targetFaculty="Joshi", needsClarification=false.
   - "Swap Patil with Deshmukh for SY-B DSA" -> intent="reschedule", resource="Deshmukh", resourceType="faculty", targetClass="SY-B", targetSubject="DSA", targetFaculty="Deshmukh", needsClarification=false.
4. intent="no_disruption": Coordinator says nothing needs changing ("all good", "never mind", "no disruption needed").
5. Only set needsClarification=true if the specific faculty member, classroom, lab, or class/subject is genuinely missing or unknown (e.g., "Sir is absent", "Lab problem", "Move a class"). Always match exact names from the Directory.`;

  try {
    const interactionPromise = ai.interactions.create({
      model: MODEL_NAME,
      input: `Extract structured timetable intent from this coordinator message:\n"${trimmed}"`,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: DISRUPTION_SCHEMA,
      },
      store: false,
    });

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error('Gemini request timed out after 12s')), 12000);
    });

    const interaction = await Promise.race([interactionPromise, timeoutPromise]);

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response.');
    }

    const parsedJson = JSON.parse(rawText) as Partial<ParsedDisruption>;
    const validIntents: DisruptionIntent[] = [
      'unavailability',
      'availability',
      'reschedule',
      'no_disruption',
    ];
    const intent: DisruptionIntent = validIntents.includes(parsedJson.intent as DisruptionIntent)
      ? (parsedJson.intent as DisruptionIntent)
      : 'unavailability';

    const normalized: ParsedDisruption = {
      intent,
      resource: String(parsedJson.resource ?? ''),
      resourceType:
        parsedJson.resourceType === 'lab' || parsedJson.resourceType === 'room'
          ? parsedJson.resourceType
          : 'faculty',
      unavailableFrom: String(parsedJson.unavailableFrom ?? '10:00'),
      unavailableUntil: String(parsedJson.unavailableUntil ?? '13:00'),
      reason: String(parsedJson.reason ?? 'Unavailable'),
      affectedClasses: Array.isArray(parsedJson.affectedClasses)
        ? parsedJson.affectedClasses.map(String)
        : [],
      targetClass: parsedJson.targetClass ? String(parsedJson.targetClass) : undefined,
      targetSubject: parsedJson.targetSubject ? String(parsedJson.targetSubject) : undefined,
      targetFaculty: parsedJson.targetFaculty ? String(parsedJson.targetFaculty) : undefined,
      targetRoom: parsedJson.targetRoom ? String(parsedJson.targetRoom) : undefined,
      targetStartTime: parsedJson.targetStartTime ? String(parsedJson.targetStartTime) : undefined,
      targetEndTime: parsedJson.targetEndTime ? String(parsedJson.targetEndTime) : undefined,
      needsClarification: Boolean(parsedJson.needsClarification),
      clarificationQuestion: parsedJson.clarificationQuestion
        ? String(parsedJson.clarificationQuestion)
        : undefined,
      clarificationOptions: Array.isArray(parsedJson.clarificationOptions)
        ? parsedJson.clarificationOptions.map(String).slice(0, 3)
        : undefined,
      confidenceNote: `Extracted by ${MODEL_NAME} and verified against the deterministic timetable engine.`,
    };

    return {
      parsed: normalized,
      parserSource: 'gemini',
      parserModel: MODEL_NAME,
      fallbackNotice: null,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unknown upstream error';
    console.warn('[ClassRescue] Gemini parser unavailable, using fallback parser:', detail);
    return {
      parsed: fallbackParseDisruption(trimmed, faculty, rooms, timetable),
      parserSource: 'fallback',
      parserModel: 'Deterministic fallback parser',
      fallbackNotice: `Gemini API was unavailable (${detail.slice(0, 120)}). Switched transparently to the built-in fallback parser.`,
    };
  }
}
