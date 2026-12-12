package com.lims.service;

import com.lims.dto.StudentRecordResponse;
import com.lims.entity.Department;
import com.lims.entity.Member;
import com.lims.entity.StudentRecord;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.MemberRepository;
import com.lims.repository.StudentRecordRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Linking rules: a directory record links to an EXISTING member only, one
 * member links to at most one record, and linking never creates accounts,
 * passwords or roles.
 */
@ExtendWith(MockitoExtension.class)
class StudentLinkingTest {
    @Mock private StudentRecordRepository students;
    @Mock private DepartmentRepository departments;
    @Mock private MemberRepository members;

    @InjectMocks private StudentService service;

    private StudentRecord record;
    private Member member;

    @BeforeEach
    void setUp() {
        Department law = new Department();
        law.setId(1L);
        law.setName("Law");
        law.setCode("LAW");
        record = new StudentRecord();
        record.setId(10L);
        record.setStudentId("L999001");
        record.setFullName("Rahim Uddin");
        record.setDepartment(law);
        record.setEnrollmentStatus("ENROLLED");
        member = new Member();
        member.setId(7L);
    }

    @Test
    void linkConnectsRecordToExistingMember() {
        when(students.findById(10L)).thenReturn(Optional.of(record));
        when(members.findById(7L)).thenReturn(Optional.of(member));
        when(students.findByMemberId(7L)).thenReturn(Optional.empty());
        when(students.save(record)).thenReturn(record);

        StudentRecordResponse response = service.linkMember(10L, 7L);

        assertEquals(7L, response.memberId());
    }

    @Test
    void linkRejectsAlreadyLinkedRecord() {
        record.setMember(member);
        when(students.findById(10L)).thenReturn(Optional.of(record));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.linkMember(10L, 9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(members, never()).findById(any());
    }

    @Test
    void linkRejectsMemberLinkedToAnotherRecord() {
        StudentRecord other = new StudentRecord();
        other.setId(11L);
        when(students.findById(10L)).thenReturn(Optional.of(record));
        when(members.findById(7L)).thenReturn(Optional.of(member));
        when(students.findByMemberId(7L)).thenReturn(Optional.of(other));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.linkMember(10L, 7L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void linkRejectsUnknownMember() {
        when(students.findById(10L)).thenReturn(Optional.of(record));
        when(members.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.linkMember(10L, 99L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void linkRejectsUnknownStudentRecord() {
        when(students.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.linkMember(99L, 7L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void unlinkClearsTheLink() {
        record.setMember(member);
        when(students.findById(10L)).thenReturn(Optional.of(record));
        when(students.save(record)).thenReturn(record);

        StudentRecordResponse response = service.unlinkMember(10L);

        assertNull(response.memberId());
    }

    @Test
    void relinkSameMemberAfterUnlink() {
        record.setMember(member);
        when(students.findById(10L)).thenReturn(Optional.of(record));
        when(students.save(record)).thenReturn(record);
        assertNull(service.unlinkMember(10L).memberId());

        when(members.findById(7L)).thenReturn(Optional.of(member));
        when(students.findByMemberId(7L)).thenReturn(Optional.empty());
        assertEquals(7L, service.linkMember(10L, 7L).memberId());
    }

    @Test
    void unlinkRejectsUnlinkedRecord() {
        when(students.findById(10L)).thenReturn(Optional.of(record));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.unlinkMember(10L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }
}
