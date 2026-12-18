package com.example.knot.comment;

import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

@Service
public class CommentService {
    private final CommentRepository commentRepository;
    private final StringRedisTemplate redis;

    @Cacheable("comments")
    public List<Comment> list(Long meetingId) { return commentRepository.findByMeetingId(meetingId); }

    public Comment create(Long meetingId, String body) {
        redis.opsForValue().increment("comment-count:" + meetingId);
        return commentRepository.save(new Comment());
    }
}
