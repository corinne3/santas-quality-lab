"""Domain knowledge of the North Pole workshop: defects, the 6M, five-whys, fixes.

Kept in one place so the deterministic analysis, the LLM prompts and the
auditor all agree on the same facts.
"""

# toy defect -> Ishikawa cause (the 6th M, Measurement, is the scale itself)
DEFECTS = {
    "paint": {"cause": "Machine", "label": "Paint smear"},
    "underfill": {"cause": "Machine", "label": "Under-filled"},
    "missing": {"cause": "Manpower", "label": "Missing part"},
    "crack": {"cause": "Material", "label": "Cracked wood"},
    "tag": {"cause": "Method", "label": "Wrong tag"},
    "frost": {"cause": "Environment", "label": "Frost damage"},
}

SIX_M = ["Machine", "Manpower", "Material", "Method", "Environment", "Measurement"]
CAUSES = SIX_M + ["Inspection"]  # Inspection = inspector throws good toys although the scale is fine

WHYS = {
    "Machine": ["Grey smears on the paint", "The paint nozzle sprays unevenly",
                "The nozzle is partly clogged", "Nozzle cleaning was skipped this week",
                "No preventive-maintenance slot in the Christmas rush schedule"],
    "Manpower": ["Parts are missing on assembled toys", "Elves skip a step at the assembly bench",
                 "New seasonal elves are on the bench", "They had a 5-minute induction only",
                 "No standard work sheet at the bench"],
    "Material": ["Wooden parts are cracked", "The wood is too dry and brittle",
                 "A new batch of pine arrived", "The supplier changed its drying process",
                 "Incoming material inspection was paused"],
    "Method": ["Toys carry the wrong tag", "Tags are printed from an old list",
               "The naughty/nice list update was not loaded", "The update procedure is manual",
               "No checklist for list changeover"],
    "Environment": ["Frost patches on toys", "Toys wait near the open stable door",
                    "The buffer zone moved next to the reindeer stable", "Layout changed to make room",
                    "No temperature check in the layout-change procedure"],
    "Measurement": ["Many good toys end up in the reject bin", "The scale reads them below 390 g",
                    "Re-weighed on the reference scale, they are fine: the scale is biased",
                    "The scale was moved and never recalibrated", "No calibration schedule and no Gage R&R study"],
    "Unclear": ["The chart crossed an alarm limit", "But the defects are spread over several causes",
                "No single cause explains half of them", "Rule-based charts also raise false alarms (about 1 round in 50)",
                "Watch the next round before acting"],
    "Inspection": ["Good toys end up in the reject bin", "The scale agrees with the reference: toys are fine",
                   "The inspector rejects on doubt", "The defect catalogue is not at the station",
                   "No visual standard (boundary samples) for inspectors"],
}

FIX = {
    "Machine": "clean and service the paint machine",
    "Manpower": "retrain the seasonal elves",
    "Material": "quarantine the dry pine batch",
    "Method": "reload the naughty/nice list",
    "Environment": "move the buffer zone back to the warm side",
    "Measurement": "recalibrate the scale (and plan a Gage R&R)",
    "Inspection": "put boundary samples at the inspection station",
    "Unclear": "look everywhere, but find nothing specific to fix",
}
