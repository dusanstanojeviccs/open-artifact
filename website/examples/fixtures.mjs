const schema = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const samples = [
  {
    id: "workspace",
    title: "Fieldwork studio",
    initial_state: {
      tasks: [
        {
          id: 1,
          title: "Refine the wordmark",
          project: "Form & Field",
          due: "Dec 08",
          done: false,
        },
        {
          id: 2,
          title: "Review the homepage",
          project: "Studio website",
          due: "Dec 10",
          done: false,
        },
        {
          id: 3,
          title: "Synthesize interview notes",
          project: "Research library",
          due: "Dec 11",
          done: false,
        },
        {
          id: 4,
          title: "Share the first direction",
          project: "Form & Field",
          due: "Dec 12",
          done: true,
        },
      ],
    },
    actions: {
      toggle_task: {
        source:
          'const task=state.tasks.find(t=>t.id===input.id); if(!task) throw new Error("Task not found"); task.done=!task.done; return state;',
        input_schema: schema({
          id: { type: "integer", minimum: 1, maximum: 4 },
        }),
      },
    },
    screens: [
      {
        id: "workspace-overview",
        group: "Application",
        name: "Studio overview",
        page: "overview",
        description: "Studio dashboard with project totals, a task list, and a weekly capacity chart.",
      },
      {
        id: "workspace-projects",
        group: "Application",
        name: "Project board",
        page: "projects",
        description:
          "Project board with three project cards, progress bars, and assigned tasks.",
      },
      {
        id: "workspace-people",
        group: "Application",
        name: "Team directory",
        page: "people",
        description:
          "Team directory listing four people, their roles, and weekly availability bars.",
      },
    ],
  },
  {
    id: "decision",
    title: "Form & Field — design review",
    initial_state: { choice: "", note: "", by: "" },
    actions: {
      save_direction: {
        source:
          "state.choice=input.choice; state.note=input.note; state.by=actor.name; return state;",
        input_schema: schema({
          choice: {
            type: "string",
            enum: ["editorial", "minimal", "expressive"],
          },
          note: { type: "string", maxLength: 500 },
        }),
      },
    },
    screens: [
      {
        id: "decision",
        group: "UI decision picker",
        name: "Choose a direction",
        description:
          "Three cover designs with the middle option selected and a feedback field below.",
      },
    ],
  },
  {
    id: "presentation",
    title: "Room to work — a studio proposal",
    initial_state: {
      notes: [
        "Introduce the idea: a calmer studio, with time to finish the work.",
        "Walk through the three habits. Ask which one would help the team most.",
        "Agree on one priority for next week. Keep the experiment small.",
      ],
    },
    actions: {
      save_note: {
        source: "state.notes[input.slide-1]=input.note; return state;",
        input_schema: schema({
          slide: { type: "integer", minimum: 1, maximum: 3 },
          note: { type: "string", maxLength: 600 },
        }),
      },
    },
    screens: [
      {
        id: "presentation-cover",
        group: "Presentation",
        name: "Room to work",
        slide: 1,
        description:
          "Presentation cover titled “Good work needs room” with a terracotta arch illustration and speaker notes.",
      },
      {
        id: "presentation-process",
        group: "Presentation",
        name: "From noise to focus",
        slide: 2,
        description:
          "Terracotta slide titled “From noise to focus” with three studio habits arranged in columns.",
      },
      {
        id: "presentation-close",
        group: "Presentation",
        name: "Make space for the work",
        slide: 3,
        description:
          "Pale green closing slide titled “Make space for the work” with slide thumbnails and speaker notes.",
      },
    ],
  },
];
