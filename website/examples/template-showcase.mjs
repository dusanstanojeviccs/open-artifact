export const templateShowcase = [
  {
    id: "software-handbook",
    template: "document",
    title: "Atlas engineering handbook",
    category: "Document editor",
    readyText: "Service dates",
    alt: "The Atlas handbook with its section outline, a departure request and a service-date callout.",
    prompt:
      "Build a software documentation editor for Atlas, our transit API. Give engineers a getting-started guide, an API reference, and an operations section. Include a working example request and a callout about service dates.",
    data: {
      name: "Atlas engineering handbook",
      sections: [
        {
          title: "Getting started",
          pages: [
            {
              title: "Your first departure",
              mdx: 'Atlas serves scheduled departures for a city\'s transit network. Use a stop identifier and a service date to request the next departures.\n\n## Make a request\n\n```http\nGET /v1/stops/central/departures?date=2026-03-16\n```\n\n<Callout title="Service dates">\n\nTrips after midnight can belong to the previous service day. Supply the date shown on the timetable.\n\n</Callout>',
            },
            {
              title: "Local environment",
              mdx: "## Start locally\n\n1. Load a sample timetable.\n2. Start the API.\n3. Query the Central stop.",
            },
          ],
        },
        {
          title: "API reference",
          pages: [
            {
              title: "Stops and departures",
              mdx: "## Departure fields\n\n- **stop_id** identifies the platform.\n- **route_id** identifies the service.\n- **scheduled_at** records the departure time.",
            },
          ],
        },
        {
          title: "Operations",
          pages: [
            {
              title: "Timetable refresh",
              mdx: "Validate the new feed, compare the number of active routes, and publish the timetable after review.",
            },
          ],
        },
      ],
    },
  },
  {
    id: "launch-board",
    template: "kanban",
    title: "First edition launch",
    category: "Kanban board",
    readyText: "Approve ink sample",
    alt: "The first edition launch board with production cards and checklists grouped by stage.",
    prompt:
      "Build a launch board for a small press releasing its first edition. Use Ready, In production, and Shipped columns. Put checkboxes on cards and give each card a concrete production checklist.",
    data: {
      name: "First edition launch",
      columns: [
        {
          title: "Ready",
          cards: [
            {
              title: "Bookshop preview",
              items: [
                { text: "Select sample chapter" },
                { text: "Prepare reading copies" },
              ],
            },
            {
              title: "Press announcement",
              items: [
                { text: "Confirm publication date", checked: true },
                { text: "Send to local press" },
              ],
            },
          ],
        },
        {
          title: "In production",
          cards: [
            {
              title: "Cover proof",
              items: [
                { text: "Check spine width", checked: true },
                { text: "Approve ink sample" },
              ],
            },
            {
              title: "Launch reading",
              items: [
                { text: "Book the venue", checked: true },
                { text: "Print invitations" },
              ],
            },
          ],
        },
        {
          title: "Shipped",
          cards: [
            {
              title: "ISBN registration",
              completed: true,
              items: [
                { text: "Register edition", checked: true },
                { text: "Verify catalogue entry", checked: true },
              ],
            },
          ],
        },
      ],
    },
  },
  {
    id: "opening-checklist",
    template: "todo",
    title: "Opening the print studio",
    category: "Todo list",
    readyText: "Mix the first ink",
    alt: "A print studio opening checklist with two completed tasks and three still to do.",
    prompt:
      "Make an opening checklist for the print studio. Mark checking the drying racks and laying out the paper as done, then list the remaining tasks for the first print run.",
    data: {
      tasks: [
        { text: "Check the drying racks", completed: true },
        { text: "Lay out the paper", completed: true },
        { text: "Mix the first ink" },
        { text: "Register the first sheet" },
        { text: "Pull a proof" },
      ],
    },
  },
  {
    id: "design-review",
    template: "presentation",
    title: "Wayfinding design review",
    category: "Presentation",
    readyText: "Finding the platform",
    alt: "The opening slide of a station wayfinding review, with the presentation navigation visible.",
    prompt:
      "Create a three-slide design review for the station wayfinding team. Open with Finding the platform, explain the signage changes, and close with the decisions needed for the pilot.",
    data: {
      slides: [
        {
          layout: "cover",
          title: "Finding the platform",
          body: "Station wayfinding · Pilot design review",
        },
        {
          title: "What changes on the concourse",
          bullets: [
            "Group signs by departure platform",
            "Repeat the platform number at each junction",
            "Give accessible routes a consistent marker",
          ],
        },
        {
          title: "Decisions for the pilot",
          bullets: [
            "Select the test station",
            "Approve sign placement",
            "Schedule the first passenger walkthrough",
          ],
        },
      ],
    },
  },
];
