package com.example.knot.meeting;

import com.example.knot.user.UserService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/meetings")
public class MeetingController {
    private final MeetingService meetingService;
    private final UserService userService;

    public MeetingController(MeetingService meetingService, UserService userService) {
        this.meetingService = meetingService;
        this.userService = userService;
    }

    @GetMapping
    public List<Meeting> findAll() {
        return meetingService.findAll();
    }

    @PostMapping("/{meetingId}/notes")
    @Operation(summary = "노트 추가")
    public void addNote(@PathVariable Long meetingId, @RequestBody String body) {
        meetingService.addNote(meetingId, body);
    }
}
