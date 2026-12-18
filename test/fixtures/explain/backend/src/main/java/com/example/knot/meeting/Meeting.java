package com.example.knot.meeting;

import com.example.knot.common.BaseEntity;
import jakarta.persistence.*;

@Entity
@Table(name = "meetings")
public class Meeting extends BaseEntity {
    @Id @GeneratedValue
    private Long id;
    private String title;
    private String summary;
    private LocalDateTime startedAt;
}
