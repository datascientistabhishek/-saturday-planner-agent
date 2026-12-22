// Talks to the FastAPI backend. The server streams events ("data: {...}"),
// and we call onEvent for each one as soon as it arrives.

async function streamEvents(url, body, onEvent) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Server error (${response.status}). Check your input and try again.`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop(); // keep the incomplete last piece
    for (const part of parts) {
      if (part.startsWith("data: ")) onEvent(JSON.parse(part.slice(6)));
    }
  }
}

export function startPlan(request, onEvent) {
  return streamEvents("/api/plan", request, onEvent);
}

export function answerQuestions(threadId, answers, onEvent) {
  return streamEvents(`/api/plan/${threadId}/answer`, answers, onEvent);
}

export async function getHistory() {
  const response = await fetch("/api/plans");
  return response.ok ? response.json() : [];
}
