package com.example.knot.meeting;

import com.example.knot.common.BaseEntity;
import org.springframework.stereotype.Service;

@Service
public class MeetingService {
    private final MeetingRepository meetingRepository;
    public List<Meeting> findAll() { return meetingRepository.findAll(); }
    public void addNote(Long id, String body) {}
}
