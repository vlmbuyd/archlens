package com.example.knot.meeting;

import com.example.knot.common.BaseEntity;
import org.springframework.stereotype.Service;

@Service
public class MeetingService {
    public List<Meeting> findAll() { return List.of(); }
    public void addNote(Long id, String body) {}
}
