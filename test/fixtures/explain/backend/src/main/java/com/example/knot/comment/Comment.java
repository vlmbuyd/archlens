package com.example.knot.comment;

import com.example.knot.common.BaseEntity;
import jakarta.persistence.*;

@Entity
public class Comment extends BaseEntity {
    @Id @GeneratedValue
    private Long id;
    private Long meetingId;
    private String body;
    private String author;
}
