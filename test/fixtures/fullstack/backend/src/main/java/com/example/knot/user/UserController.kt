package com.example.knot.user

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/users")
class UserController(private val userService: UserService) {
    @GetMapping("/me")
    fun me() = userService.me()

    @GetMapping(value = ["/{id}"])
    fun find(@PathVariable id: Long) = userService.find(id)
}
