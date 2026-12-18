package com.example.knot.comment;

import com.example.knot.meeting.MeetingService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/meetings/{meetingId}/comments")
public class CommentController {
    private final CommentService commentService;
    private final MeetingService meetingService;

    @GetMapping
    public List<Comment> list(@PathVariable Long meetingId) { return commentService.list(meetingId); }

    @PostMapping
    public void create(@PathVariable Long meetingId, @RequestBody String body) { commentService.create(meetingId, body); }
}
